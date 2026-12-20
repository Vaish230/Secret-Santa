import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const envBefore = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { handleMatching }, { manageEvents }, { handleQuestionnaire }, { handleChat }, { handleParticipants }] = await Promise.all([
  import('../src/shared/local-document-store'),
  import('../src/shared/dynamo'),
  import('../src/modules/events/matching.handler'),
  import('../src/modules/events/manage.handler'),
  import('../src/modules/events/questionnaire.handler'),
  import('../src/modules/events/chat.handler'),
  import('../src/modules/events/participants.handler'),
]);

const ORG = 'org-host-test';
const HOST = 'host-cognito-sub';
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path,
  pathParameters: params,
  body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);

describe('Host participation and private assignment authorization', () => {
  let directory = '';
  let store: InstanceType<typeof LocalDocumentStore>;

  beforeEach(async () => {
    if (!directory) directory = await mkdtemp(join(tmpdir(), 'sss-host-assignment-'));
    const dataPath = join(directory, 'data.json');
    process.env.LOCAL_DATA_FILE = dataPath;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    process.env.CHAT_TABLE_NAME = LOCAL_CHAT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const seed = async (eventId: string, joinedUsers: string[]) => {
    const now = new Date().toISOString();
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `EVENT#${eventId}`, SK: 'META', id: eventId, orgId: ORG, ownerUserId: HOST,
      name: 'Host Assignment Test', status: 'open', eventDate: '2099-12-25', participationDeadline: '2099-12-20',
      minBudget: 10, maxBudget: 100, rules: '', createdAt: now, participantVersion: joinedUsers.length, exclusionVersion: 0,
    } }));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `ORG#${ORG}`, SK: `MEMBER#${HOST}`, userId: HOST, orgId: ORG, role: 'event-organizer',
    } }));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `USER#${HOST}`, SK: 'PROFILE', userId: HOST, name: 'Event Host',
    } }));
    for (const userId of joinedUsers) {
      await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
        PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}`, entityType: 'EVENT_PARTICIPANT', userId,
        displayName: userId === HOST ? 'Event Host' : `Name ${userId}`, joinedAt: now, questionnaireStatus: 'NOT_STARTED',
      } }));
      await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
        PK: `USER#${userId}`, SK: 'PROFILE', userId, name: userId === HOST ? 'Event Host' : `Name ${userId}`,
      } }));
    }
  };

  const matchingRequest = (eventId: string, method: string, suffix: string, sub = HOST, body?: unknown, extraParams: Record<string, string> = {}) =>
    handleMatching(makeEvent(method, `/orgs/${ORG}/events/${eventId}${suffix}`, sub, body, { orgId: ORG, eventId, ...extraParams }));
  const startReveal = (eventId: string) => manageEvents(makeEvent('POST', `/orgs/${ORG}/events/${eventId}/reveal/start`, HOST, {}, { orgId: ORG, eventId, action: 'start' }));

  it('backfills a legacy unjoined Host before matching and grants only their own assignment', async () => {
    const eventId = 'host-legacy-no-draw';
    await seed(eventId, ['participant-a', 'participant-b']);
    expect((await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${HOST}` } }))).Item).toBeUndefined();

    await matchingRequest(eventId, 'POST', '/matching/generate');
    await startReveal(eventId);
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    const assignments = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `ASSIGNMENT#${String(meta.Item?.activeDrawId)}#` },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(assignments.Items).toHaveLength(3);
    expect(assignments.Items?.some((item) => item.giverUserId === HOST)).toBe(true);
    expect(assignments.Items?.some((item) => item.recipientUserId === HOST)).toBe(true);
    expect((await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${HOST}` } }))).Item).toBeDefined();
    const participantList = await handleParticipants(makeEvent('GET', `/orgs/${ORG}/events/${eventId}/participants`, HOST, undefined, { orgId: ORG, eventId })) as { participants: Array<Record<string, unknown>> };
    expect(participantList.participants).toHaveLength(3);
    expect(participantList.participants.filter((participant) => participant.isHost)).toEqual([expect.objectContaining({ displayName: 'Event Host', isHost: true })]);
    await expect(matchingRequest(eventId, 'GET', '/assignment/me')).resolves.toMatchObject({ eventId });
  });

  it('includes an explicitly joined Host in the draw and allows only each participant to retrieve their own active assignment', async () => {
    const eventId = 'host-explicitly-joined';
    await seed(eventId, ['participant-a', 'participant-b']);
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: 'INVITE#host-invite', SK: 'META', inviteCode: 'host-invite', eventId, orgId: ORG,
      status: 'active', expiresAt: Math.floor(Date.now() / 1000) + 3600,
    } }));
    await manageEvents(makeEvent('POST', '/events/join', HOST, { inviteCode: 'host-invite' }));
    await manageEvents(makeEvent('POST', '/events/join', HOST, { inviteCode: 'host-invite' }));
    expect((await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
    }))).Items).toHaveLength(3);

    await matchingRequest(eventId, 'POST', '/restrictions', HOST, {
      giverUserId: 'participant-a', excludedUserId: 'participant-b', mutual: false,
    });
    await matchingRequest(eventId, 'POST', '/matching/generate');
    await startReveal(eventId);
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    const drawId = String(meta.Item?.activeDrawId);
    const assignmentsResult = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `ASSIGNMENT#${drawId}#` },
    })) as { Items?: Array<Record<string, unknown>> };
    const assignments = assignmentsResult.Items ?? [];
    const expectedRoster = new Set([HOST, 'participant-a', 'participant-b']);
    expect(new Set(assignments.map((item) => item.giverUserId))).toEqual(expectedRoster);
    expect(new Set(assignments.map((item) => item.recipientUserId))).toEqual(expectedRoster);
    expect(assignments.every((item) => item.giverUserId !== item.recipientUserId)).toBe(true);
    expect(assignments.some((item) => item.giverUserId === 'participant-a' && item.recipientUserId === 'participant-b')).toBe(false);

    const hostStoredAssignment = assignments.find((item) => item.giverUserId === HOST);
    const expectedHostRecipient = ((await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: {
      PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${String(hostStoredAssignment?.recipientUserId)}`,
    } }))) as { Item?: Record<string, unknown> }).Item?.displayName;
    const hostView = await matchingRequest(eventId, 'GET', '/assignment/me');
    expect(hostView).toMatchObject({ recipientDisplayName: expectedHostRecipient });
    expect(JSON.stringify(hostView)).not.toContain(HOST);
    const questionnaire = await handleQuestionnaire(makeEvent('PUT', `/orgs/${ORG}/events/${eventId}/questionnaire/me`, HOST, { schemaVersion: 2 }, { orgId: ORG, eventId, scope: 'me' }));
    expect(questionnaire).toHaveProperty('answers.schemaVersion', 2);
    const completedHost = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${HOST}` } }))) as { Item?: Record<string, unknown> };
    expect(completedHost.Item?.questionnaireStatus).toBe('SUBMITTED');

    const participantStoredAssignment = assignments.find((item) => item.giverUserId === 'participant-a');
    const expectedParticipantRecipient = ((await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: {
      PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${String(participantStoredAssignment?.recipientUserId)}`,
    } }))) as { Item?: Record<string, unknown> }).Item?.displayName;
    const participantView = await matchingRequest(eventId, 'GET', '/assignment/me', 'participant-a', undefined, { giverUserId: HOST });
    expect(participantView).toMatchObject({ recipientDisplayName: expectedParticipantRecipient });
    expect(JSON.stringify(participantView)).not.toContain(HOST);

    await expect(matchingRequest(eventId, 'GET', '/assignment/me', 'outsider', undefined, { giverUserId: HOST }))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const hostChat = await handleChat(makeEvent('GET', `/orgs/${ORG}/events/${eventId}/chat`, HOST, undefined, { orgId: ORG, eventId }));
    expect(hostChat).toHaveProperty('conversations');
    expect(JSON.stringify(hostChat)).not.toMatch(/host-cognito-sub|participant-a|participant-b|recipientUserId|giverUserId/);

    await store.send(new UpdateCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: 'SET activeDrawId = :drawId', ExpressionAttributeValues: { ':drawId': 'a-different-active-draw' },
    }));
    await expect(matchingRequest(eventId, 'GET', '/assignment/me', HOST))
      .rejects.toMatchObject({ status: 404, code: 'ASSIGNMENT_NOT_FOUND' });
  });

  it('requires explicit confirmation and atomically rematches a legacy active draw to include its Host', async () => {
    const eventId = 'host-active-legacy';
    const oldDraw = 'old-draw';
    await seed(eventId, ['participant-a', 'participant-b']);
    await store.send(new UpdateCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: 'SET activeDrawId = :draw, drawParticipantCount = :count, drawGeneratedAt = :generated',
      ExpressionAttributeValues: { ':draw': oldDraw, ':count': 2, ':generated': new Date().toISOString() },
    }));
    for (const [giverUserId, recipientUserId] of [['participant-a', 'participant-b'], ['participant-b', 'participant-a']]) {
      await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: {
        PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${oldDraw}#${giverUserId}`, entityType: 'EVENT_ASSIGNMENT',
        eventId, drawId: oldDraw, giverUserId, recipientUserId, createdAt: new Date().toISOString(),
      } }));
    }

    await expect(matchingRequest(eventId, 'POST', '/matching/host-inclusion-rematch', HOST, {}))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(await matchingRequest(eventId, 'GET', '/matching')).toMatchObject({ generated: true, participantCount: 2, hostRematchRequired: true });

    const rematched = await matchingRequest(eventId, 'POST', '/matching/host-inclusion-rematch', HOST, { confirmReplaceExistingDraw: true });
    expect(rematched).toMatchObject({ generated: true, participantCount: 3, hostRematchRequired: false });
    const unrevealedMeta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(unrevealedMeta.Item?.revealState).toBe('not_started');
    await startReveal(eventId);
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(meta.Item?.activeDrawId).not.toBe(oldDraw);
    const current = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `ASSIGNMENT#${String(meta.Item?.activeDrawId)}#` },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(current.Items).toHaveLength(3);
    expect(new Set(current.Items?.map((item) => item.giverUserId))).toEqual(new Set([HOST, 'participant-a', 'participant-b']));
    expect((await store.send(new GetCommand({ TableName: LOCAL_VAULT_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${oldDraw}#participant-a` } }))).Item).toBeDefined();
    await expect(matchingRequest(eventId, 'GET', '/assignment/me')).resolves.toMatchObject({ eventId });
  });

  it('preserves a legacy active draw when host-inclusion matching is impossible', async () => {
    const eventId = 'host-impossible-rematch';
    const oldDraw = 'old-draw';
    await seed(eventId, ['participant-a', 'participant-b']);
    await store.send(new UpdateCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: 'SET activeDrawId = :draw, drawParticipantCount = :count',
      ExpressionAttributeValues: { ':draw': oldDraw, ':count': 2 },
    }));
    for (const [giverUserId, recipientUserId] of [['participant-a', 'participant-b'], ['participant-b', 'participant-a']]) {
      await store.send(new PutCommand({ TableName: LOCAL_VAULT_TABLE, Item: {
        PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${oldDraw}#${giverUserId}`, entityType: 'EVENT_ASSIGNMENT',
        eventId, drawId: oldDraw, giverUserId, recipientUserId, createdAt: new Date().toISOString(),
      } }));
    }
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `EVENT#${eventId}`, SK: `EXCLUSION#${HOST}#participant-a`, entityType: 'EVENT_EXCLUSION',
      eventId, giverUserId: HOST, excludedUserId: 'participant-a', createdAt: new Date().toISOString(),
    } }));
    await store.send(new PutCommand({ TableName: LOCAL_MAIN_TABLE, Item: {
      PK: `EVENT#${eventId}`, SK: `EXCLUSION#${HOST}#participant-b`, entityType: 'EVENT_EXCLUSION',
      eventId, giverUserId: HOST, excludedUserId: 'participant-b', createdAt: new Date().toISOString(),
    } }));

    await expect(matchingRequest(eventId, 'POST', '/matching/host-inclusion-rematch', HOST, { confirmReplaceExistingDraw: true }))
      .rejects.toMatchObject({ status: 409, code: 'MATCHING_IMPOSSIBLE' });
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(meta.Item?.activeDrawId).toBe(oldDraw);
    expect(meta.Item?.drawParticipantCount).toBe(2);
    expect((await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `ASSIGNMENT#${oldDraw}#` },
    }))).Items).toHaveLength(2);
  });
});
