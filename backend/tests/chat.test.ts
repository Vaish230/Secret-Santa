import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const previous = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { handler: handleChat }] = await Promise.all([
  import('../src/shared/local-document-store'), import('../src/shared/dynamo'), import('../src/modules/events/chat.handler'),
]);

const makeEvent = (method: string, sub: string, body?: unknown, path = '/chat', eventId = 'event-chat'): APIGatewayProxyEventV2 => ({
  rawPath: `/orgs/org-chat/events/${eventId}${path}`, pathParameters: { orgId: 'org-chat', eventId },
  body: body === undefined ? undefined : JSON.stringify(body), isBase64Encoded: false,
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, email: `${sub}@private.test`, name: `Private ${sub}` } } } },
} as unknown as APIGatewayProxyEventV2);
const resultData = async (response: unknown) => {
  const value = response as { statusCode: number; body: string };
  const parsed = JSON.parse(value.body);
  if (value.statusCode !== 200) throw Object.assign(new Error(parsed.error?.message), { statusCode: value.statusCode, parsed });
  return parsed.data;
};

describe('anonymous gift chat', () => {
  let dir = '';
  let file = '';
  let store: InstanceType<typeof LocalDocumentStore>;
  beforeEach(async () => {
    if (!dir) { dir = await mkdtemp(join(tmpdir(), 'sss-chat-')); file = join(dir, 'db.json'); }
    process.env.LOCAL_DATA_FILE = file;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE; process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    delete process.env.CHAT_TABLE_NAME;
    store = new LocalDocumentStore(file); await store.reset(); setDynamoClientForTests(store);
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'META', orgId: 'org-chat', activeDrawId: 'draw-secret' } }));
    for (const userId of ['giver', 'recipient', 'unrelated', 'organizer', 'admin', 'self']) await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-chat', SK: `PARTICIPANT#${userId}`, userId } }));
    for (const [giverUserId, recipientUserId] of [['giver', 'recipient'], ['unrelated', 'other']] as const) {
      await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: `ASSIGNMENT#draw-secret#${giverUserId}`, entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId, recipientUserId } }));
    }
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#self', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'self', recipientUserId: 'self' } }));
  });
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });

  it('allows giver and recipient to access the same persisted conversation with viewer-relative labels and no identity leaks', async () => {
    // Model a two-person reciprocal draw: each viewer can be both giver and recipient.
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#recipient', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'recipient', recipientUserId: 'giver' } }));
    const send = await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'hello' })));
    expect(send.message.sender).toBe('You');
    const fromRecipient = await resultData(await handleChat(makeEvent('GET', 'recipient')));
    const recipientView = fromRecipient.conversations.find((conversation: { relationship: string }) => conversation.relationship === 'YOUR_SECRET_SANTA');
    expect(recipientView.messages[0].sender).toBe('Unknown');
    expect(recipientView.messages[0].text).toBe('hello');
    const reply = await resultData(await handleChat(makeEvent('POST', 'recipient', { relationship: 'YOUR_SECRET_SANTA', text: 'reply' })));
    expect(reply.message.sender).toBe('You');
    const fromGiver = await resultData(await handleChat(makeEvent('GET', 'giver')));
    const giverView = fromGiver.conversations.find((conversation: { relationship: string }) => conversation.relationship === 'ASSIGNED_RECIPIENT');
    expect(giverView.messages.map((message: { sender: string }) => message.sender)).toEqual(['You', 'Unknown']);
    store = new LocalDocumentStore(file); setDynamoClientForTests(store);
    const afterReload = await resultData(await handleChat(makeEvent('GET', 'recipient')));
    const recipientAfterReload = afterReload.conversations.find((conversation: { relationship: string }) => conversation.relationship === 'YOUR_SECRET_SANTA');
    expect(recipientAfterReload.messages).toHaveLength(2);
    expect(recipientAfterReload.messages.map((message: { sender: string }) => message.sender)).toEqual(['Unknown', 'You']);
    const giverAfterReload = await resultData(await handleChat(makeEvent('GET', 'giver')));
    const giverAfterReloadView = giverAfterReload.conversations.find((conversation: { relationship: string }) => conversation.relationship === 'ASSIGNED_RECIPIENT');
    expect(giverAfterReloadView.messages.map((message: { sender: string }) => message.sender)).toEqual(['You', 'Unknown']);
    const json = JSON.stringify({ send, fromRecipient, fromGiver });
    for (const privateValue of ['"giver"', '"recipient"', '@private.test', 'Private giver', 'Private recipient']) expect(json).not.toContain(privateValue);
    expect(json).not.toContain('recipientUserId'); expect(json).not.toContain('senderUserId');
  });

  it('keeps an unrelated participant limited to their own assignment conversation', async () => {
    const sent = await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'pair secret' })));
    const other = await resultData(await handleChat(makeEvent('GET', 'unrelated')));
    expect(other.conversations).toHaveLength(1);
    expect(other.conversations[0].messages).toEqual([]);
    expect(JSON.stringify(other)).not.toContain(sent.message.text);
  });

  it.each(['organizer', 'admin'])('denies %s without an assignment', async (user) => {
    const response = await handleChat(makeEvent('GET', user)) as { statusCode: number; body: string };
    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain(user);
    expect(response.body).not.toContain('@private.test');
  });

  it('rejects empty and oversized messages', async () => {
    await expect(resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: '  ' })))).rejects.toMatchObject({ statusCode: 400 });
    await expect(resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'x'.repeat(2001) })))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('denies a participant without an active assignment', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'PARTICIPANT#no-assignment', userId: 'no-assignment' } }));
    const response = await handleChat(makeEvent('GET', 'no-assignment')) as { statusCode: number; body: string };
    expect(response.statusCode).toBe(403);
  });

  it('rejects a self-pairing', async () => {
    const response = await handleChat(makeEvent('GET', 'self')) as { statusCode: number };
    expect(response.statusCode).toBe(403);
  });

  it('counts only incoming messages and marks them read with a persistent per-user cursor', async () => {
    // Reciprocal assignments share the canonical partition but represent one conversation.
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#recipient', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'recipient', recipientUserId: 'giver' } }));
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'incoming' })));
    const recipientUnread = await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')));
    expect(recipientUnread.unread).toHaveLength(1);
    expect(recipientUnread.unread[0]).toMatchObject({ relationship: 'YOUR_SECRET_SANTA', count: 1 });
    const repeatedPoll = await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')));
    expect(repeatedPoll.unread[0].count).toBe(1);
    const giverUnread = await resultData(await handleChat(makeEvent('GET', 'giver', undefined, '/chat/unread')));
    expect(giverUnread.unread).toEqual([{ relationship: 'ASSIGNED_RECIPIENT', count: 0 }]);
    await resultData(await handleChat(makeEvent('POST', 'recipient', { relationship: 'YOUR_SECRET_SANTA', text: 'my own message' })));
    expect((await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')))).unread[0].count).toBe(1);
    expect((await resultData(await handleChat(makeEvent('GET', 'giver', undefined, '/chat/unread')))).unread[0].count).toBe(1);
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'incoming two' })));
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'incoming three' })));
    expect((await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')))).unread[0].count).toBe(3);
    await Promise.all([
      handleChat(makeEvent('POST', 'recipient', { relationship: 'YOUR_SECRET_SANTA' }, '/chat/read')),
      handleChat(makeEvent('POST', 'recipient', { relationship: 'YOUR_SECRET_SANTA' }, '/chat/read')),
    ]);
    store = new LocalDocumentStore(file); setDynamoClientForTests(store);
    const afterRefresh = await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')));
    expect(afterRefresh.unread[0].count).toBe(0);
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'after read' })));
    expect((await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')))).unread[0].count).toBe(1);
  });

  it('returns zero unread messages for both assignment relationships when conversations and cursors are empty', async () => {
    for (const userId of ['viewer', 'incoming-giver']) await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-chat', SK: `PARTICIPANT#${userId}`, userId } }));
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#viewer', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'viewer', recipientUserId: 'recipient' } }));
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#incoming-giver', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'incoming-giver', recipientUserId: 'viewer' } }));
    const response = await resultData(await handleChat(makeEvent('GET', 'viewer', undefined, '/chat/unread')));
    expect(response.unread).toEqual([
      { relationship: 'ASSIGNED_RECIPIENT', count: 0 },
      { relationship: 'YOUR_SECRET_SANTA', count: 0 },
    ]);
  });

  it('returns a safe configuration error when chat storage is missing', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#recipient', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'recipient', recipientUserId: 'giver' } }));
    delete process.env.CHAT_TABLE_NAME;
    delete process.env.LOCAL_TEST_MODE;
    const response = await handleChat(makeEvent('GET', 'giver', undefined, '/chat/unread')) as { statusCode: number; body: string };
    expect(response.statusCode).toBe(503);
    expect(response.body).toContain('NOT_CONFIGURED');
    expect(response.body).not.toContain('dynamodb');
    process.env.LOCAL_TEST_MODE = '1';
  });

  it('rejects chat access when an event has no active draw', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#no-draw', SK: 'META', orgId: 'org-chat' } }));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#no-draw', SK: 'PARTICIPANT#giver', userId: 'giver' } }));
    const response = await handleChat(makeEvent('GET', 'giver', undefined, '/chat/unread', 'no-draw')) as { statusCode: number; body: string };
    expect(response.statusCode).toBe(409);
    expect(response.body).toContain('MATCHING_NOT_GENERATED');
  });

  it('treats a malformed stored read cursor as unread from the start', async () => {
    const { createHash } = await import('node:crypto');
    const conversationPk = `PAIR#${createHash('sha256').update(['event-chat', 'draw-secret', ...['giver', 'recipient'].sort()].join('\u0000')).digest('hex')}`;
    const cursorSk = `READ#${createHash('sha256').update('recipient').digest('hex')}`;
    await store.send(new PutCommand({ TableName: LOCAL_CHAT_TABLE, Item: { PK: conversationPk, SK: cursorSk, lastReadSK: 42 } }));
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-chat', SK: 'ASSIGNMENT#draw-secret#recipient', entityType: 'EVENT_ASSIGNMENT', drawId: 'draw-secret', giverUserId: 'recipient', recipientUserId: 'giver' } }));
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'unread despite bad cursor' })));
    const response = await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread')));
    expect(response.unread).toEqual([{ relationship: 'YOUR_SECRET_SANTA', count: 1 }]);
  });

  it('keeps unread counts independent per event', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-two', SK: 'META', orgId: 'org-chat', activeDrawId: 'draw-two' } }));
    for (const userId of ['giver', 'recipient']) await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { PK: 'EVENT#event-two', SK: `PARTICIPANT#${userId}`, userId } }));
    await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: { PK: 'EVENT#event-two', SK: 'ASSIGNMENT#draw-two#giver', drawId: 'draw-two', giverUserId: 'giver', recipientUserId: 'recipient' } }));
    await resultData(await handleChat(makeEvent('POST', 'giver', { relationship: 'ASSIGNED_RECIPIENT', text: 'event one only' })));
    const otherEvent = await resultData(await handleChat(makeEvent('GET', 'recipient', undefined, '/chat/unread', 'event-two')));
    expect(otherEvent.unread[0].count).toBe(0);
  });

  it('does not disclose unread information to an unrelated participant', async () => {
    const response = await handleChat(makeEvent('GET', 'organizer', undefined, '/chat/unread')) as { statusCode: number; body: string };
    expect(response.statusCode).toBe(403);
    expect(response.body).not.toContain('giver');
    expect(response.body).not.toContain('recipient');
  });
});
