import { createHash } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { FriendshipObservationAnswers, FriendshipQuestionnaireView } from '@sss/shared';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { dynamo } from '../../shared/dynamo';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventParticipant, vaultTable } from './event-access';
import { DynamoParticipantRepository } from './participant.repository';
import { resolveParticipantDisplayName, usableDisplayName } from './display-name';

const consentSchema = z.object({ consentToBeDescribed: z.boolean() }).strict();
const responseSchema = z.object({
  targetToken: z.string().regex(/^[a-f0-9]{64}$/),
  expectedUpdatedAt: z.string().datetime().nullable(),
  consentToUseAsClue: z.boolean(),
  answers: z.object({
    funnyHabit: z.string().trim().max(300).default(''),
    memorableMoment: z.string().trim().max(500).default(''),
    insideJoke: z.string().trim().max(300).default(''),
    groupAssociation: z.string().trim().max(300).default(''),
  }).strict(),
}).strict();

const tokenFor = (eventId: string, userId: string) => createHash('sha256').update(`${eventId}\u0000friendship-target\u0000${userId}`).digest('hex');
const sourceKey = (sourceUserId: string, targetUserId: string) => `FRIENDSHIP#SOURCE#${sourceUserId}#${targetUserId}`;
const targetKey = (targetUserId: string, sourceUserId: string) => `FRIENDSHIP#TARGET#${targetUserId}#${sourceUserId}`;
const consentKey = (userId: string) => `FRIENDSHIP#CONSENT#${userId}`;

const queryPrefix = async (tableName: string, eventId: string, prefix: string) => {
  const rows: Array<Record<string, unknown>> = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': prefix },
      ConsistentRead: true,
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    }));
    rows.push(...(result.Items ?? []));
    exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);
  return rows;
};

const participantNames = async (eventId: string) => {
  const repository = new DynamoParticipantRepository(mainTable());
  const participants = await repository.list(eventId);
  const valid = participants.flatMap((item) => typeof item.userId === 'string' ? [{ id: item.userId, record: item }] : []);
  const profiles = await repository.getProfileNames(valid.filter(({ record }) => !usableDisplayName(record.displayName)).map(({ id }) => id));
  const names = new Map<string, string>();
  for (const item of valid) {
    const name = resolveParticipantDisplayName(item.record.displayName, profiles.get(item.id));
    if (usableDisplayName(name)) names.set(item.id, name);
  }
  return names;
};

const canEdit = async (eventId: string, record: Record<string, unknown>) => {
  const deadline = typeof record.participationDeadline === 'string' ? record.participationDeadline : '';
  if (record.status !== 'open' || !/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline < new Date().toISOString().slice(0, 10)
    || record.revealState === 'revealed' || record.revealState === 'completed') return false;
  const started = await dynamo.send(new GetCommand({ TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'REVEAL_PARTY#SESSION' }, ConsistentRead: true }));
  return !started.Item;
};

const eventWriteGuard = (eventId: string, today: string, now: string) => ({
  Update: {
    TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    UpdateExpression: 'SET updatedAt = :now',
    ConditionExpression: '#status = :open AND participationDeadline >= :today AND (revealState = :notStarted OR attribute_not_exists(revealState))',
    ExpressionAttributeNames: { '#status': 'status' },
    ExpressionAttributeValues: { ':open': 'open', ':notStarted': 'not_started', ':today': today, ':now': now },
  },
});

const getMine = async (eventId: string, viewerId: string, record: Record<string, unknown>): Promise<FriendshipQuestionnaireView> => {
  const names = await participantNames(eventId);
  const targets = [...names]
    .filter(([userId]) => userId !== viewerId)
    .map(([userId, displayName]) => ({ targetToken: tokenFor(eventId, userId), displayName }));
  const targetById = new Map([...names].map(([userId, displayName]) => [userId, { targetToken: tokenFor(eventId, userId), displayName }]));
  const [rows, consent] = await Promise.all([
    queryPrefix(vaultTable(), eventId, `FRIENDSHIP#SOURCE#${viewerId}#`),
    dynamo.send(new GetCommand({ TableName: vaultTable(), Key: { PK: `EVENT#${eventId}`, SK: consentKey(viewerId) }, ConsistentRead: true })),
  ]);
  const responses = rows.flatMap((row) => {
    if (typeof row.targetUserId !== 'string' || row.sourceUserId !== viewerId || row.targetUserId === viewerId) return [];
    const target = targetById.get(row.targetUserId);
    if (!target) return [];
    const raw = row.answers && typeof row.answers === 'object' ? row.answers as Record<string, unknown> : {};
    const answers: FriendshipObservationAnswers = {
      ...(typeof raw.funnyHabit === 'string' ? { funnyHabit: raw.funnyHabit } : {}),
      ...(typeof raw.memorableMoment === 'string' ? { memorableMoment: raw.memorableMoment } : {}),
      ...(typeof raw.insideJoke === 'string' ? { insideJoke: raw.insideJoke } : {}),
      ...(typeof raw.groupAssociation === 'string' ? { groupAssociation: raw.groupAssociation } : {}),
    };
    return [{ ...target, answers, consentToUseAsClue: row.consentToUseAsClue === true, ...(typeof row.updatedAt === 'string' ? { updatedAt: row.updatedAt } : {}) }];
  });
  return { targets, responses, consentToBeDescribed: consent.Item?.consentToBeDescribed === true, canEdit: await canEdit(eventId, record) };
};

export const handleFriendshipQuestionnaire = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  await requireEventParticipant(eventId, principal);
  const method = event.requestContext.http.method;
  const path = event.rawPath ?? '';
  if (method === 'GET' && path.endsWith('/friendship-questionnaire')) return getMine(eventId, principal.userId, record);
  if (method !== 'PUT') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  if (!(await canEdit(eventId, record))) throw new AppError(409, 'FRIENDSHIP_QUESTIONNAIRE_LOCKED', 'Friendship responses can be changed before the event deadline and before Reveal Party starts.');
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  if (path.endsWith('/friendship-questionnaire/consent')) {
    const input = parseJsonBody(event, consentSchema);
    try {
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        eventWriteGuard(eventId, today, now),
        { Update: { TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` }, UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'attribute_exists(PK)', ExpressionAttributeValues: { ':now': now } } },
        { Put: { TableName: vaultTable(), Item: { PK: `EVENT#${eventId}`, SK: consentKey(principal.userId), entityType: 'FRIENDSHIP_SUBJECT_CONSENT', eventId, userId: principal.userId, consentToBeDescribed: input.consentToBeDescribed, updatedAt: now } } },
      ] }));
    } catch (error) {
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) throw new AppError(409, 'FRIENDSHIP_QUESTIONNAIRE_LOCKED', 'The event changed or its questionnaire is locked. Refresh and try again.');
      throw error;
    }
    return getMine(eventId, principal.userId, await getEventRecord(eventId));
  }
  if (!path.endsWith('/friendship-questionnaire/responses')) throw new AppError(404, 'NOT_FOUND', 'Friendship questionnaire route not found.');
  const input = parseJsonBody(event, responseSchema);
  const names = await participantNames(eventId);
  const targetUserId = [...names.keys()].find((userId) => tokenFor(eventId, userId) === input.targetToken);
  if (!targetUserId || targetUserId === principal.userId) throw new AppError(400, 'INVALID_FRIENDSHIP_TARGET', 'Choose another joined participant in this event.');
  const base = { eventId, sourceUserId: principal.userId, targetUserId, answers: input.answers, consentToUseAsClue: input.consentToUseAsClue, updatedAt: now };
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      eventWriteGuard(eventId, today, now),
      { Update: { TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` }, UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'attribute_exists(PK)', ExpressionAttributeValues: { ':now': now } } },
      { Put: {
        TableName: vaultTable(), Item: { ...base, PK: `EVENT#${eventId}`, SK: sourceKey(principal.userId, targetUserId), entityType: 'FRIENDSHIP_SOURCE_RESPONSE' },
        ConditionExpression: input.expectedUpdatedAt === null ? 'attribute_not_exists(PK)' : 'updatedAt = :expectedUpdatedAt',
        ...(input.expectedUpdatedAt === null ? {} : { ExpressionAttributeValues: { ':expectedUpdatedAt': input.expectedUpdatedAt } }),
      } },
      { Put: {
        TableName: vaultTable(), Item: { ...base, PK: `EVENT#${eventId}`, SK: targetKey(targetUserId, principal.userId), entityType: 'FRIENDSHIP_TARGET_RESPONSE' },
        ConditionExpression: input.expectedUpdatedAt === null ? 'attribute_not_exists(PK)' : 'updatedAt = :expectedUpdatedAt',
        ...(input.expectedUpdatedAt === null ? {} : { ExpressionAttributeValues: { ':expectedUpdatedAt': input.expectedUpdatedAt } }),
      } },
    ] }));
  } catch (error) {
    if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
      const current = await dynamo.send(new GetCommand({ TableName: vaultTable(), Key: { PK: `EVENT#${eventId}`, SK: sourceKey(principal.userId, targetUserId) }, ConsistentRead: true }));
      if ((typeof current.Item?.updatedAt === 'string' ? current.Item.updatedAt : null) !== input.expectedUpdatedAt) throw new AppError(409, 'FRIENDSHIP_RESPONSE_CHANGED', 'This response was updated in another tab. Refresh before saving your changes.');
      throw new AppError(409, 'FRIENDSHIP_QUESTIONNAIRE_LOCKED', 'The event changed or your participation changed. Refresh and try again.');
    }
    throw error;
  }
  return getMine(eventId, principal.userId, await getEventRecord(eventId));
};

export const handler = handle(handleFriendshipQuestionnaire);
