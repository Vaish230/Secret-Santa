import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const envBefore = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { manageEvents }, { handleMatching }] = await Promise.all([
  import('../src/shared/local-document-store'), import('../src/shared/dynamo'),
  import('../src/modules/events/manage.handler'), import('../src/modules/events/matching.handler'),
]);

const HOST = 'reveal-host';
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path, pathParameters: params, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, name: 'Reveal Host', 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);

describe('Reveal Party lifecycle and assignment gating', () => {
  let directory = '';
  let store: InstanceType<typeof LocalDocumentStore>;
  let eventId = '';

  beforeEach(async () => {
    if (!directory) directory = await mkdtemp(join(tmpdir(), 'sss-reveal-party-'));
    const dataPath = join(directory, 'data.json');
    process.env.LOCAL_DATA_FILE = dataPath;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    process.env.CHAT_TABLE_NAME = LOCAL_CHAT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
    const created = await manageEvents(makeEvent('POST', '/events', HOST, {
      name: 'Reveal test', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 50,
    })) as { id: string };
    eventId = created.id;
    const invite = await manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId })) as { inviteCode: string };
    await manageEvents(makeEvent('POST', '/events/join', 'reveal-friend', { inviteCode: invite.inviteCode }));
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const generate = () => handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
  const assignment = (user = HOST, extra: Record<string, string> = {}) => handleMatching(makeEvent('GET', `/events/${eventId}/assignment/me`, user, undefined, { eventId, ...extra }));
  const reveal = (action: 'start' | 'complete', user = HOST) => manageEvents(makeEvent('POST', `/events/${eventId}/reveal/${action}`, user, {}, { eventId, action }));

  it('allows only each participant to retrieve their own assignment before Reveal Party', async () => {
    await expect(assignment()).rejects.toMatchObject({ status: 404, code: 'MATCHING_NOT_GENERATED' });
    await generate();
    const stored = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(stored.Item?.revealState).toBe('not_started');
    const hostView = await assignment() as Record<string, unknown>;
    expect(hostView).toHaveProperty('eventId', eventId);
    expect(hostView).toHaveProperty('recipientDisplayName');
    expect(JSON.stringify(hostView)).not.toMatch(/giverUserId|recipientUserId|reveal-friend/);
    const friendView = await assignment('reveal-friend') as Record<string, unknown>;
    expect(friendView).toHaveProperty('eventId', eventId);
    expect(JSON.stringify(friendView)).not.toMatch(/giverUserId|recipientUserId|reveal-host/);
    await expect(assignment('outsider')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await reveal('start');
    const spoofedHostView = await assignment(HOST, { giverUserId: 'reveal-friend' }) as Record<string, unknown>;
    expect(spoofedHostView).toEqual(hostView);
    await expect(assignment(HOST, { requestedUserId: 'reveal-friend' })).resolves.toEqual(hostView);
    expect(JSON.stringify([hostView, friendView])).not.toMatch(/giverUserId|recipientUserId|assignments|reveal-friend|reveal-host/);
  });

  it('limits reveal management to the Host and rejects missing draws and invalid transitions', async () => {
    await expect(reveal('start')).rejects.toMatchObject({ status: 409, code: 'REVEAL_REQUIRES_DRAW' });
    await expect(reveal('complete')).rejects.toMatchObject({ status: 409, code: 'REVEAL_REQUIRES_DRAW' });
    await generate();
    await expect(reveal('complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_REVEAL_TRANSITION' });
    await expect(reveal('start', 'reveal-friend')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: 'ORG#reveal-org', SK: 'MEMBER#reveal-admin', userId: 'reveal-admin', orgId: 'reveal-org', role: 'organisation-administrator',
    } }));
    await expect(reveal('start', 'reveal-admin')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await reveal('start');
    await expect(reveal('start')).rejects.toMatchObject({ status: 409, code: 'INVALID_REVEAL_TRANSITION' });
    await reveal('complete');
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(meta.Item).toMatchObject({ revealState: 'completed', status: 'completed' });
    await expect(assignment(HOST)).resolves.toMatchObject({ eventId });
    await expect(assignment('reveal-friend')).resolves.toMatchObject({ eventId });
    await expect(reveal('complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_REVEAL_TRANSITION' });
  });

  it('does not grant reveal controls to an organization administrator', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: 'ORG#hosted-org', SK: 'MEMBER#reveal-admin', userId: 'reveal-admin', orgId: 'hosted-org', role: 'organisation-administrator',
    } }));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: 'EVENT#hosted-event', SK: 'META', id: 'hosted-event', orgId: 'hosted-org', ownerUserId: HOST, activeDrawId: 'draw-hosted', revealState: 'not_started',
    } }));
    await expect(manageEvents(makeEvent('POST', '/orgs/hosted-org/events/hosted-event/reveal/start', 'reveal-admin', {}, {
      orgId: 'hosted-org', eventId: 'hosted-event', action: 'start',
    }))).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('preserves access for a legacy active draw without an explicit revealState field', async () => {
    const current = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    const legacyRecord = Object.fromEntries(Object.entries(current.Item ?? {}).filter(([key]) => key !== 'revealState'));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: { ...legacyRecord, activeDrawId: 'legacy-draw' } }));
    const legacy = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    const members = ['reveal-host', 'reveal-friend'];
    for (const [index, giverUserId] of members.entries()) {
      await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: {
        PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#legacy-draw#${giverUserId}`, entityType: 'EVENT_ASSIGNMENT',
        drawId: 'legacy-draw', giverUserId, recipientUserId: members[(index + 1) % members.length], createdAt: new Date().toISOString(),
      } }));
    }
    expect(legacy.Item?.revealState).toBeUndefined();
    await expect(assignment()).resolves.toMatchObject({ eventId });
    const summary = await manageEvents(makeEvent('GET', `/events/${eventId}`, HOST, undefined, { eventId })) as Record<string, unknown>;
    expect(summary.revealState).toBe('revealed');
  });
});
