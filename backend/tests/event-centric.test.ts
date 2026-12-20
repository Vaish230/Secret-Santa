import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const envBefore = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { manageEvents }, { getEvent }, { handleMatching }, { handleChat }, { handleQuestionnaire }] = await Promise.all([
  import('../src/shared/local-document-store'),
  import('../src/shared/dynamo'),
  import('../src/modules/events/manage.handler'),
  import('../src/modules/events/get.handler'),
  import('../src/modules/events/matching.handler'),
  import('../src/modules/events/chat.handler'),
  import('../src/modules/events/questionnaire.handler'),
]);

const HOST = 'standalone-host';
const ORG = 'legacy-org';
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path,
  pathParameters: params,
  body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, name: 'Exchange Host', 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);

describe('event-centric creation with group-event compatibility', () => {
  let directory = '';
  let store: InstanceType<typeof LocalDocumentStore>;
  let nextEvent = 0;

  beforeEach(async () => {
    if (!directory) directory = await mkdtemp(join(tmpdir(), 'sss-event-centric-'));
    const dataPath = join(directory, 'data.json');
    process.env.LOCAL_DATA_FILE = dataPath;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    process.env.CHAT_TABLE_NAME = LOCAL_CHAT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
    nextEvent += 1;
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const createInput = (name: string) => ({
    name, description: 'Friends exchange', eventDate: '2099-12-25', participationDeadline: '2099-12-20',
    minBudget: 20, maxBudget: 80, currency: 'CAD', rules: 'Tone: cheerful',
  });

  it('creates a standalone event, indexes its Host, accepts an event invite, and serves private event features', async () => {
    const created = await manageEvents(makeEvent('POST', '/events', HOST, createInput(`Standalone ${nextEvent}`))) as Record<string, unknown>;
    expect(created).toMatchObject({ name: `Standalone ${nextEvent}`, currency: 'CAD', ownerUserId: HOST });
    expect(created).not.toHaveProperty('orgId');
    const eventId = String(created.id);
    const hostParticipant = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${HOST}` } }))) as { Item?: Record<string, unknown> };
    expect(hostParticipant.Item).toMatchObject({ userId: HOST, displayName: 'Exchange Host', GSI2PK: `USER#${HOST}`, questionnaireStatus: 'NOT_STARTED' });

    const invitation = await manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId })) as { inviteCode: string };
    const joined = await manageEvents(makeEvent('POST', '/events/join', 'standalone-friend', { inviteCode: invitation.inviteCode })) as Record<string, unknown>;
    expect(joined).toMatchObject({ eventId, joined: true });
    expect(joined).not.toHaveProperty('orgId');
    const friendMembership = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `ORG#${ORG}`, SK: 'MEMBER#standalone-friend' } }))) as { Item?: Record<string, unknown> };
    expect(friendMembership.Item).toBeUndefined();

    const summary = await getEvent(makeEvent('GET', `/events/${eventId}`, HOST, undefined, { eventId })) as Record<string, unknown>;
    expect(summary).toMatchObject({ id: eventId, currency: 'CAD', participantCount: 2, isParticipant: true, canManage: true });
    expect(summary).not.toHaveProperty('orgId');
    const list = await manageEvents(makeEvent('GET', '/events', HOST)) as unknown as Array<Record<string, unknown>>;
    expect(list).toEqual([expect.objectContaining({ id: eventId, currency: 'CAD', participantCount: 2 })]);
    const friendEvents = await manageEvents(makeEvent('GET', '/events', 'standalone-friend')) as unknown as Array<Record<string, unknown>>;
    expect(friendEvents.map((event) => event.id)).toContain(eventId);
    await expect(getEvent(makeEvent('GET', `/events/${eventId}`, 'unrelated-user', undefined, { eventId })))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `ORG#${ORG}`, SK: 'MEMBER#standalone-admin', userId: 'standalone-admin', orgId: ORG, role: 'organisation-administrator',
    } }));
    await expect(manageEvents(makeEvent('GET', `/events/${eventId}/manage`, 'standalone-admin', undefined, { eventId })))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(handleQuestionnaire(makeEvent('GET', `/events/${eventId}/questionnaire/me`, HOST, undefined, { eventId, scope: 'me' })))
      .resolves.toEqual({ answers: null });
    await handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
    await manageEvents(makeEvent('POST', `/events/${eventId}/reveal/start`, HOST, {}, { eventId, action: 'start' }));
    await expect(handleMatching(makeEvent('GET', `/events/${eventId}/assignment/me`, HOST, undefined, { eventId })))
      .resolves.toMatchObject({ eventId, currency: 'CAD' });
    const chat = await handleChat(makeEvent('GET', `/events/${eventId}/chat`, HOST, undefined, { eventId })) as Record<string, unknown>;
    expect(chat).toHaveProperty('conversations');
    expect(JSON.stringify(chat)).not.toMatch(/standalone-host|standalone-friend|recipientUserId|giverUserId/);
  });

  it('persists complete and partial settings updates and reopens against the resulting deadline', async () => {
    const created = await manageEvents(makeEvent('POST', '/events', HOST, createInput(`Settings ${nextEvent}`))) as Record<string, unknown>;
    const eventId = String(created.id);
    const updated = await manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, {
      name: 'Updated event', participationDeadline: '2099-12-21', maxBudget: 95,
    }, { eventId })) as Record<string, unknown>;
    expect(updated).toMatchObject({ name: 'Updated event', participationDeadline: '2099-12-21', maxBudget: 95, minBudget: 20, currency: 'CAD' });
    const persisted = await manageEvents(makeEvent('GET', `/events/${eventId}/manage`, HOST, undefined, { eventId })) as Record<string, unknown>;
    expect(persisted).toMatchObject({ name: 'Updated event', participationDeadline: '2099-12-21', maxBudget: 95, minBudget: 20, currency: 'CAD' });
    await expect(manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, { status: 'open', participationDeadline: '2000-01-01' }, { eventId })))
      .rejects.toMatchObject({ status: 409, code: 'INVALID_LIFECYCLE' });
  });

  it('requires an explicit reopen after a deadline extension and keeps matched rosters locked', async () => {
    const created = await manageEvents(makeEvent('POST', '/events', HOST, createInput(`Reopen ${nextEvent}`))) as Record<string, unknown>;
    const eventId = String(created.id);
    await store.send(new UpdateCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' }, UpdateExpression: 'SET #status = :locked', ExpressionAttributeNames: { '#status': 'status' }, ExpressionAttributeValues: { ':locked': 'locked' } }));
    const deadlineOnly = await manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, { participationDeadline: '2099-12-21' }, { eventId })) as Record<string, unknown>;
    expect(deadlineOnly.status).toBe('locked');
    const reopened = await manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, { status: 'open' }, { eventId })) as Record<string, unknown>;
    expect(reopened).toMatchObject({ status: 'open', participationDeadline: '2099-12-21', revealState: 'not_started' });
    const invitation = await manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId })) as { inviteCode: string };
    await manageEvents(makeEvent('POST', '/events/join', 'reopen-friend', { inviteCode: invitation.inviteCode }));

    await handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
    const matchedMeta = await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } })) as { Item?: Record<string, unknown> };
    const drawId = matchedMeta.Item?.activeDrawId;
    await expect(manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, { status: 'locked' }, { eventId }))).resolves.toMatchObject({ status: 'locked' });
    await expect(manageEvents(makeEvent('PATCH', `/events/${eventId}/manage`, HOST, { status: 'open' }, { eventId }))).rejects.toMatchObject({ status: 409, code: 'EVENT_MATCHED' });
    await expect(manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId }))).rejects.toMatchObject({ status: 409, code: 'INVALID_LIFECYCLE' });
    const after = await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } })) as { Item?: Record<string, unknown> };
    expect(after.Item?.activeDrawId).toBe(drawId);
  });

  it('continues to create, retrieve, invite, and join existing organization-linked events', async () => {
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `ORG#${ORG}`, SK: `MEMBER#${HOST}`, userId: HOST, orgId: ORG, role: 'event-organizer',
    } }));
    const created = await manageEvents(makeEvent('POST', `/orgs/${ORG}/events`, HOST, createInput(`Linked ${nextEvent}`), { orgId: ORG })) as Record<string, unknown>;
    expect(created).toMatchObject({ orgId: ORG, currency: 'CAD', GSI1PK: `ORG#${ORG}` });
    const eventId = String(created.id);
    const summary = await getEvent(makeEvent('GET', `/orgs/${ORG}/events/${eventId}`, HOST, undefined, { orgId: ORG, eventId })) as Record<string, unknown>;
    expect(summary).toMatchObject({ orgId: ORG, currency: 'CAD', participantCount: 1, isParticipant: true });

    const invitation = await manageEvents(makeEvent('POST', `/orgs/${ORG}/events/${eventId}/invite`, HOST, {}, { orgId: ORG, eventId })) as { inviteCode: string };
    const joined = await manageEvents(makeEvent('POST', '/events/join', 'legacy-friend', { inviteCode: invitation.inviteCode })) as Record<string, unknown>;
    expect(joined).toMatchObject({ eventId, orgId: ORG, joined: true });
    const membership = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `ORG#${ORG}`, SK: 'MEMBER#legacy-friend' } }))) as { Item?: Record<string, unknown> };
    expect(membership.Item).toMatchObject({ orgId: ORG, role: 'participant' });
    const participantRows = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(participantRows.Items).toHaveLength(2);
  });
});
