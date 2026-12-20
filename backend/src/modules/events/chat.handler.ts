import { createHash, randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { z } from 'zod';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { LOCAL_CHAT_TABLE } from '../../shared/local-document-store';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventParticipant, vaultTable } from './event-access';

const MAX_MESSAGE_LENGTH = 2000;
const sendSchema = z.object({
  relationship: z.enum(['ASSIGNED_RECIPIENT', 'YOUR_SECRET_SANTA']),
  text: z.string().trim().min(1, 'Message cannot be empty.').max(MAX_MESSAGE_LENGTH, `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`),
}).strict();
const readSchema = z.object({ relationship: z.enum(['ASSIGNED_RECIPIENT', 'YOUR_SECRET_SANTA']) }).strict();

const chatTable = () => {
  const env = loadEnv();
  if (env.CHAT_TABLE_NAME) return env.CHAT_TABLE_NAME;
  if (env.LOCAL_TEST_MODE === '1') return LOCAL_CHAT_TABLE;
  throw new AppError(503, 'NOT_CONFIGURED', 'Chat storage is not configured.');
};

type Pair = { relationship: 'ASSIGNED_RECIPIENT' | 'YOUR_SECRET_SANTA'; giver: string; recipient: string };
type StoredMessage = { PK: string; SK: string; messageId: string; senderUserId: string; text: string; createdAt: string };

const findIncomingAssignment = async (eventId: string, drawId: string, userId: string) => {
  let startKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: vaultTable(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `ASSIGNMENT#${drawId}#` },
      ConsistentRead: true,
      ...(startKey ? { ExclusiveStartKey: startKey } : {}),
    }));
    const found = (result.Items ?? []).find((item) => item.drawId === drawId && item.recipientUserId === userId && typeof item.giverUserId === 'string');
    if (found && typeof found.giverUserId === 'string') return found.giverUserId;
    startKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (startKey);
  return undefined;
};

const conversationKey = (eventId: string, drawId: string, giver: string, recipient: string) =>
  `PAIR#${createHash('sha256').update([eventId, drawId, ...[giver, recipient].sort()].join('\u0000')).digest('hex')}`;
const readCursorKey = (viewerId: string) => `READ#${createHash('sha256').update(viewerId).digest('hex')}`;

const queryMessages = async (pk: string) => {
  const messages: StoredMessage[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: chatTable(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': pk, ':prefix': 'MESSAGE#' },
      ScanIndexForward: true,
      ...(startKey ? { ExclusiveStartKey: startKey } : {}),
    }));
    messages.push(...(result.Items ?? []) as StoredMessage[]);
    startKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (startKey);
  return [...new Map(messages.map((message) => [message.SK || message.messageId, message])).values()];
};

const contextKey = (pk: string) => ({ PK: pk, SK: 'META' });
const readPairContext = async (pk: string, candidates: Pair[], viewerId: string): Promise<Pair> => {
  const result = await dynamo.send(new GetCommand({ TableName: chatTable(), Key: contextKey(pk), ConsistentRead: true }));
  const storedGiver = result.Item?.assignmentGiverUserId;
  const storedRecipient = result.Item?.assignmentRecipientUserId;
  const stored = candidates.find((pair) => pair.giver === storedGiver && pair.recipient === storedRecipient);
  if (stored) return stored;
  // A legacy two-person reciprocal draw has one shared partition and no direction metadata.
  // Prefer the incoming assignment for its recipient and the outgoing assignment for its giver.
  return candidates.find((pair) => pair.relationship === (pair.recipient === viewerId ? 'YOUR_SECRET_SANTA' : 'ASSIGNED_RECIPIENT')) ?? candidates[0]!;
};

const uniqueConversationGroups = (eventId: string, drawId: string, pairs: Pair[]) => {
  const groups = new Map<string, Pair[]>();
  for (const pair of pairs) {
    const pk = conversationKey(eventId, drawId, pair.giver, pair.recipient);
    groups.set(pk, [...(groups.get(pk) ?? []), pair]);
  }
  return [...groups].map(([pk, candidates]) => ({ pk, candidates }));
};

const savePairContext = async (pk: string, pair: Pair) => {
  try {
    await dynamo.send(new PutCommand({
      TableName: chatTable(),
      Item: { ...contextKey(pk), entityType: 'ANONYMOUS_CHAT_PAIR', assignmentGiverUserId: pair.giver, assignmentRecipientUserId: pair.recipient },
      ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)',
    }));
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
  }
};

const senderLabel = (messageSenderId: string, viewerId: string) =>
  messageSenderId === viewerId ? 'You' as const : 'Unknown' as const;

const toViewMessages = (messages: StoredMessage[], viewerId: string, pair: Pick<Pair, 'giver' | 'recipient'>) => messages.flatMap((message) => {
  const isPairParticipant = viewerId === pair.giver || viewerId === pair.recipient;
  const isPairSender = message.senderUserId === pair.giver || message.senderUserId === pair.recipient;
  if (!isPairParticipant || !isPairSender) return [];
  const sender = senderLabel(message.senderUserId, viewerId);
  // Only the two assignment participants are eligible to appear in this view.
  if (!sender) return [];
  return [{ messageId: message.messageId, text: message.text, createdAt: message.createdAt, sender }];
});

const unreadCount = async (pk: string, viewerId: string) => {
  const [cursor, messages] = await Promise.all([
    dynamo.send(new GetCommand({ TableName: chatTable(), Key: { PK: pk, SK: readCursorKey(viewerId) }, ConsistentRead: true })),
    queryMessages(pk),
  ]);
  const lastReadSK = typeof cursor.Item?.lastReadSK === 'string' ? cursor.Item.lastReadSK : '';
  const uniqueMessages = new Map(messages.map((message) => [message.SK || message.messageId, message]));
  return [...uniqueMessages.values()].reduce((count, message) => count + (message.senderUserId !== viewerId && message.SK > lastReadSK ? 1 : 0), 0);
};

const markRead = async (pk: string, viewerId: string) => {
  const messages = await queryMessages(pk);
  const lastReadSK = messages.at(-1)?.SK;
  if (!lastReadSK) return;
  const key = { PK: pk, SK: readCursorKey(viewerId) };
  // Optimistic compare-and-set prevents a slower concurrent mark-read from moving the
  // persisted cursor backwards after another request has already advanced it.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await dynamo.send(new GetCommand({ TableName: chatTable(), Key: key, ConsistentRead: true }));
    const previous = typeof current.Item?.lastReadSK === 'string' ? current.Item.lastReadSK : undefined;
    if (previous && previous >= lastReadSK) return;
    try {
      await dynamo.send(new PutCommand({
        TableName: chatTable(),
        Item: { ...key, entityType: 'ANONYMOUS_CHAT_READ_CURSOR', lastReadSK, updatedAt: new Date().toISOString() },
        ConditionExpression: previous ? 'lastReadSK = :previous' : 'attribute_not_exists(PK)',
        ...(previous ? { ExpressionAttributeValues: { ':previous': previous } } : {}),
      }));
      return;
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
    }
  }
};

const resolvePairs = async (eventId: string, drawId: string, viewerId: string): Promise<Pair[]> => {
  const own = await dynamo.send(new GetCommand({
    TableName: vaultTable(), Key: { PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${drawId}#${viewerId}` }, ConsistentRead: true,
  }));
  const outgoing = typeof own.Item?.recipientUserId === 'string' && own.Item.drawId === drawId
    ? own.Item.recipientUserId : undefined;
  const incoming = await findIncomingAssignment(eventId, drawId, viewerId);
  if (outgoing === viewerId || incoming === viewerId) {
    throw new AppError(403, 'CHAT_UNAVAILABLE', 'Anonymous chat is unavailable for this assignment.');
  }
  const pairs: Pair[] = [];
  if (outgoing) pairs.push({ relationship: 'ASSIGNED_RECIPIENT', giver: viewerId, recipient: outgoing });
  if (incoming) pairs.push({ relationship: 'YOUR_SECRET_SANTA', giver: incoming, recipient: viewerId });
  return pairs;
};

export const handleChat = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  await requireEventParticipant(eventId, principal);
  const drawId = typeof record.activeDrawId === 'string' ? record.activeDrawId : undefined;
  if (!drawId) throw new AppError(409, 'MATCHING_NOT_GENERATED', 'Anonymous chat becomes available after the Host generates matching.');
  const pairs = await resolvePairs(eventId, drawId, principal.userId);
  if (pairs.length === 0) throw new AppError(403, 'CHAT_UNAVAILABLE', 'Anonymous chat is unavailable for this assignment.');
  const method = event.requestContext.http.method;
  const path = event.rawPath ?? '';

  if (path.endsWith('/chat/unread') && method === 'GET') {
    return { unread: await Promise.all(uniqueConversationGroups(eventId, drawId, pairs).map(async ({ pk, candidates }) => {
      const pair = await readPairContext(pk, candidates, principal.userId);
      return { relationship: pair.relationship, count: await unreadCount(pk, principal.userId) };
    })) };
  }
  if (path.endsWith('/chat/read') && method === 'POST') {
    const input = parseJsonBody(event, readSchema);
    const pair = pairs.find((candidate) => candidate.relationship === input.relationship);
    if (!pair) throw new AppError(403, 'CHAT_UNAVAILABLE', 'Anonymous chat is unavailable for this assignment.');
    await markRead(conversationKey(eventId, drawId, pair.giver, pair.recipient), principal.userId);
    return { markedRead: true };
  }

  if (method === 'GET') {
    return { conversations: await Promise.all(uniqueConversationGroups(eventId, drawId, pairs).map(async ({ pk, candidates }) => {
      const pair = await readPairContext(pk, candidates, principal.userId);
      return { relationship: pair.relationship, messages: toViewMessages(await queryMessages(pk), principal.userId, pair) };
    })) };
  }
  if (method === 'POST') {
    const input = parseJsonBody(event, sendSchema);
    const pair = pairs.find((candidate) => candidate.relationship === input.relationship);
    if (!pair) throw new AppError(403, 'CHAT_UNAVAILABLE', 'Anonymous chat is unavailable for this assignment.');
    const pk = conversationKey(eventId, drawId, pair.giver, pair.recipient);
    await savePairContext(pk, pair);
    const createdAt = new Date().toISOString();
    const messageId = randomUUID();
    await dynamo.send(new PutCommand({ TableName: chatTable(), Item: {
      PK: pk,
      SK: `MESSAGE#${createdAt}#${messageId}`,
      entityType: 'ANONYMOUS_CHAT_MESSAGE',
      messageId,
      senderUserId: principal.userId,
      text: input.text,
      createdAt,
    }, ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)' }));
    return { message: { messageId, text: input.text, createdAt, sender: 'You' as const } };
  }
  throw new AppError(404, 'NOT_FOUND', 'Chat route not found.');
};

export const handler = handle(handleChat);
