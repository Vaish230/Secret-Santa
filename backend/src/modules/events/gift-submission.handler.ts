import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { LOCAL_GAME_TABLE } from '../../shared/local-document-store';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventParticipant, vaultTable } from './event-access';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const uploadInput = z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']) }).strict();
const completeInput = z.object({ submissionId: z.string().uuid(), description: z.string().trim().max(500).default('') }).strict();
const s3 = new S3Client({});

const gameTable = () => {
  const env = loadEnv();
  if (env.LOCAL_TEST_MODE === '1') return LOCAL_GAME_TABLE;
  const name = env.GAME_TABLE_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Gift submission storage is not configured.');
  return name;
};
const bucketName = () => {
  const name = loadEnv().UPLOADS_BUCKET_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Gift image storage is not configured.');
  return name;
};
const assignmentFor = async (eventId: string, drawId: string, giverId: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: vaultTable(), Key: { PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${drawId}#${giverId}` }, ConsistentRead: true }));
  if (result.Item?.drawId !== drawId || typeof result.Item.recipientUserId !== 'string' || result.Item.recipientUserId === giverId) {
    throw new AppError(403, 'ASSIGNMENT_NOT_FOUND', 'A valid private event assignment is required.');
  }
  return result.Item.recipientUserId;
};
const submissionKey = (eventId: string, drawId: string, giverId: string) => ({ PK: `EVENT#${eventId}`, SK: `GIFT#${drawId}#${giverId}` });

export const handleGiftSubmission = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  await requireEventParticipant(eventId, principal);
  const drawId = typeof record.activeDrawId === 'string' ? record.activeDrawId : undefined;
  if (!drawId) throw new AppError(409, 'MATCHING_NOT_GENERATED', 'Gift submissions open after Secret Santa matching is generated.');
  const method = event.requestContext.http.method;
  const path = event.rawPath ?? '';

  if (method === 'GET' && path.endsWith('/gift-submission/me')) {
    const result = await dynamo.send(new GetCommand({ TableName: gameTable(), Key: submissionKey(eventId, drawId, principal.userId), ConsistentRead: true }));
    return { submitted: result.Item?.status === 'SUBMITTED', description: result.Item?.status === 'SUBMITTED' && typeof result.Item.description === 'string' ? result.Item.description : '' };
  }
  if (method === 'POST' && path.endsWith('/gift-submission/upload-url')) {
    if (record.revealState !== 'not_started') throw new AppError(409, 'SUBMISSION_LOCKED', 'Gift submissions are locked after Reveal Party starts.');
    const input = parseJsonBody(event, uploadInput);
    const recipientUserId = await assignmentFor(eventId, drawId, principal.userId);
    const submissionId = randomUUID();
    const extension = input.contentType === 'image/jpeg' ? 'jpg' : input.contentType === 'image/png' ? 'png' : 'webp';
    const objectKey = `events/${eventId}/draws/${drawId}/gifts/${submissionId}.${extension}`;
    const now = new Date().toISOString();
    await dynamo.send(new PutCommand({ TableName: gameTable(), Item: {
      ...submissionKey(eventId, drawId, principal.userId), entityType: 'ANONYMOUS_GIFT_SUBMISSION',
      GSI1PK: `EVENT#${eventId}#RECIPIENT#${recipientUserId}`, GSI1SK: `GIFT#${drawId}`,
      eventId, drawId, giverUserId: principal.userId, recipientUserId, submissionId, objectKey,
      contentType: input.contentType, status: 'PENDING_UPLOAD', updatedAt: now,
    } }));
    const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: bucketName(), Key: objectKey, ContentType: input.contentType }), { expiresIn: 300 });
    return { submissionId, uploadUrl, requiredHeaders: { 'content-type': input.contentType } };
  }
  if (method === 'POST' && path.endsWith('/gift-submission/complete')) {
    if (record.revealState !== 'not_started') throw new AppError(409, 'SUBMISSION_LOCKED', 'Gift submissions are locked after Reveal Party starts.');
    const input = parseJsonBody(event, completeInput);
    const key = submissionKey(eventId, drawId, principal.userId);
    const current = await dynamo.send(new GetCommand({ TableName: gameTable(), Key: key, ConsistentRead: true }));
    if (current.Item?.submissionId !== input.submissionId || current.Item.status !== 'PENDING_UPLOAD' || typeof current.Item.objectKey !== 'string' || typeof current.Item.contentType !== 'string') {
      throw new AppError(409, 'UPLOAD_NOT_FOUND', 'The pending gift image upload was not found. Request a new upload link.');
    }
    try {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucketName(), Key: current.Item.objectKey }));
      if (!head.ContentLength || head.ContentLength > MAX_UPLOAD_BYTES || head.ContentType !== current.Item.contentType) throw new AppError(400, 'INVALID_UPLOAD', 'Gift images must be a supported image no larger than 8 MB.');
      const firstBytes = await s3.send(new GetObjectCommand({ Bucket: bucketName(), Key: current.Item.objectKey, Range: 'bytes=0-11' }));
      const signature = await firstBytes.Body?.transformToByteArray();
      const isJpeg = current.Item.contentType === 'image/jpeg' && signature?.[0] === 0xff && signature?.[1] === 0xd8 && signature?.[2] === 0xff;
      const isPng = current.Item.contentType === 'image/png' && signature?.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
      const isWebp = current.Item.contentType === 'image/webp' && signature && String.fromCharCode(...signature.slice(0, 4)) === 'RIFF' && String.fromCharCode(...signature.slice(8, 12)) === 'WEBP';
      if (!isJpeg && !isPng && !isWebp) throw new AppError(400, 'INVALID_UPLOAD', 'The uploaded file is not a supported image.');
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(400, 'UPLOAD_INCOMPLETE', 'The image upload has not completed. Please upload it again.');
    }
    await dynamo.send(new UpdateCommand({ TableName: gameTable(), Key: key,
      UpdateExpression: 'SET #status = :submitted, description = :description, submittedAt = :now, updatedAt = :now',
      ConditionExpression: 'submissionId = :submissionId AND #status = :pending AND drawId = :drawId',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':submitted': 'SUBMITTED', ':pending': 'PENDING_UPLOAD', ':description': input.description, ':now': new Date().toISOString(), ':submissionId': input.submissionId, ':drawId': drawId },
    }));
    return { submitted: true };
  }
  const roundMatch = path.match(/\/gift-submission\/rounds\/(\d+)$/);
  if (method === 'GET' && roundMatch) {
    const roundNumber = Number(roundMatch[1]);
    const party = await dynamo.send(new GetCommand({ TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'REVEAL_PARTY#SESSION' }, ConsistentRead: true }));
    const sessionId = party.Item?.sessionId;
    if (typeof sessionId !== 'string' || !['guessing', 'closing', 'results', 'revealing', 'giver_revealed', 'completed'].includes(String(party.Item?.state))) {
      throw new AppError(409, 'GIFT_NOT_REVEALED', 'Gift submissions become visible when the Host opens Reveal Party.');
    }
    const roundSk = `REVEAL_PARTY#ROUND#${sessionId}#${String(roundNumber).padStart(6, '0')}`;
    const round = await dynamo.send(new GetCommand({ TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: roundSk }, ConsistentRead: true }));
    if (round.Item?.sessionId !== sessionId || typeof round.Item.recipientUserId !== 'string') throw new AppError(404, 'ROUND_NOT_FOUND', 'Reveal Party round not found.');
    const submissions = await dynamo.send(new QueryCommand({ TableName: gameTable(), IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND GSI1SK = :sk',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}#RECIPIENT#${round.Item.recipientUserId}`, ':sk': `GIFT#${drawId}` },
      Limit: 1,
    }));
    const submission = submissions.Items?.find((item) => item.drawId === drawId && item.status === 'SUBMITTED' && typeof item.objectKey === 'string');
    if (!submission) return { imageUrl: null, description: '' };
    const imageUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucketName(), Key: String(submission.objectKey) }), { expiresIn: 90 });
    return { imageUrl, description: typeof submission.description === 'string' ? submission.description : '' };
  }
  throw new AppError(404, 'NOT_FOUND', 'Gift submission route not found.');
};

export const handler = handle(handleGiftSubmission);
