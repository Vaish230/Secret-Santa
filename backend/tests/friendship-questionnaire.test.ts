import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const envBefore = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { manageEvents }, { handleFriendshipQuestionnaire }, { handleRevealParty }] = await Promise.all([
  import('../src/shared/local-document-store'), import('../src/shared/dynamo'),
  import('../src/modules/events/manage.handler'), import('../src/modules/events/friendship-questionnaire.handler'), import('../src/modules/events/reveal-party.handler'),
]);

const HOST = 'friend-host';
const FRIEND = 'friend-a';
const GUEST = 'friend-b';
const MEMBERS = [HOST, FRIEND, GUEST];
const NAMES: Record<string, string> = { [HOST]: 'Host Person', [FRIEND]: 'Friend A', [GUEST]: 'Friend B' };
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path, pathParameters: params, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, name: NAMES[sub] ?? sub, 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);
const targetToken = (eventId: string, userId: string) => createHash('sha256').update(`${eventId}\u0000friendship-target\u0000${userId}`).digest('hex');

describe('private event friendship questionnaire', () => {
  let directory = '';
  let store: InstanceType<typeof LocalDocumentStore>;
  let eventId = '';

  beforeEach(async () => {
    if (!directory) directory = await mkdtemp(join(tmpdir(), 'sss-friendship-'));
    const dataPath = join(directory, 'data.json');
    process.env.LOCAL_DATA_FILE = dataPath;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    process.env.CHAT_TABLE_NAME = LOCAL_CHAT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
    const created = await manageEvents(makeEvent('POST', '/events', HOST, {
      name: 'Friendship test', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 50,
    })) as { id: string };
    eventId = created.id;
    const invitation = await manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId })) as { inviteCode: string };
    await manageEvents(makeEvent('POST', '/events/join', FRIEND, { inviteCode: invitation.inviteCode }));
    await manageEvents(makeEvent('POST', '/events/join', GUEST, { inviteCode: invitation.inviteCode }));
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const call = (method: 'GET' | 'PUT', suffix = '', user = HOST, body?: unknown) => handleFriendshipQuestionnaire(makeEvent(
    method, `/events/${eventId}/friendship-questionnaire${suffix}`, user, body, { eventId },
  ));

  it('allows observations about other participants, prevents self targeting, and isolates each author’s responses', async () => {
    const hostInitial = await call('GET') as { targets: Array<{ targetToken: string; displayName: string }>; responses: unknown[] };
    expect(hostInitial.targets.map((item) => item.displayName).sort()).toEqual(['Friend A', 'Friend B']);
    expect(JSON.stringify(hostInitial)).not.toContain(HOST);
    expect(JSON.stringify(hostInitial)).not.toContain(FRIEND);
    const friendToken = hostInitial.targets.find((item) => item.displayName === NAMES[FRIEND])?.targetToken;
    expect(friendToken).toBeTruthy();

    const body = { targetToken: friendToken, expectedUpdatedAt: null, consentToUseAsClue: true, answers: { funnyHabit: 'does a little victory dance', memorableMoment: '', insideJoke: '', groupAssociation: '' } };
    const hostSaved = await call('PUT', '/responses', HOST, body) as { responses: Array<{ targetToken: string; answers: { funnyHabit?: string }; consentToUseAsClue: boolean }> };
    expect(hostSaved.responses).toEqual([expect.objectContaining({ targetToken: friendToken, consentToUseAsClue: true, answers: expect.objectContaining({ funnyHabit: 'does a little victory dance' }) })]);
    await expect(call('PUT', '/responses', HOST, { ...body, targetToken: targetToken(eventId, HOST) })).rejects.toMatchObject({ status: 400, code: 'INVALID_FRIENDSHIP_TARGET' });
    await expect(call('PUT', '/responses', HOST, { ...body, sourceUserId: FRIEND })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    const friendView = await call('GET', '', FRIEND) as { responses: Array<{ answers: { funnyHabit?: string } }> };
    expect(friendView.responses).toEqual([]);
    await call('PUT', '/responses', FRIEND, { ...body, targetToken: targetToken(eventId, HOST), answers: { funnyHabit: 'own response about the Host', memorableMoment: '', insideJoke: '', groupAssociation: '' } });
    const hostAfterFriendSave = await call('GET', '', HOST) as { responses: Array<{ answers: { funnyHabit?: string } }> };
    expect(hostAfterFriendSave.responses).toHaveLength(1);
    expect(hostAfterFriendSave.responses[0]?.answers.funnyHabit).toBe('does a little victory dance');

    const sourceCopies = await store.send(new QueryCommand({ TableName: LOCAL_VAULT_TABLE,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `FRIENDSHIP#SOURCE#${HOST}#${FRIEND}` },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(sourceCopies.Items).toHaveLength(1);
    expect(sourceCopies.Items?.[0]).toMatchObject({ sourceUserId: HOST, targetUserId: FRIEND, consentToUseAsClue: true });
  });

  it('requires both author consent and subject consent, and supports withdrawing either permission', async () => {
    const view = await call('GET', '', FRIEND) as { targets: Array<{ targetToken: string; displayName: string }>; consentToBeDescribed: boolean };
    expect(view.consentToBeDescribed).toBe(false);
    const token = view.targets.find((item) => item.displayName === NAMES[HOST])?.targetToken;
    await call('PUT', '/responses', FRIEND, { targetToken: token, expectedUpdatedAt: null, consentToUseAsClue: true, answers: { funnyHabit: 'arrives with a bright umbrella', memorableMoment: '', insideJoke: '', groupAssociation: '' } });
    const notConsented = await store.send(new QueryCommand({ TableName: LOCAL_VAULT_TABLE,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `FRIENDSHIP#TARGET#${HOST}#` },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(notConsented.Items?.[0]?.consentToUseAsClue).toBe(true);
    const consented = await call('PUT', '/consent', HOST, { consentToBeDescribed: true }) as { consentToBeDescribed: boolean };
    expect(consented.consentToBeDescribed).toBe(true);
    await expect(call('PUT', '/consent', HOST, { consentToBeDescribed: false })).resolves.toMatchObject({ consentToBeDescribed: false });
    const updatedView = await call('GET', '', FRIEND) as { responses: Array<{ updatedAt?: string; consentToUseAsClue: boolean }> };
    const saved = updatedView.responses[0];
    await call('PUT', '/responses', FRIEND, { targetToken: token, expectedUpdatedAt: saved?.updatedAt, consentToUseAsClue: false, answers: { funnyHabit: 'arrives with a bright umbrella', memorableMoment: '', insideJoke: '', groupAssociation: '' } });
    expect((await call('GET', '', FRIEND) as { responses: Array<{ consentToUseAsClue: boolean }> }).responses[0]?.consentToUseAsClue).toBe(false);
  });

  it('rejects stale updates and locks edits atomically when Reveal Party starts', async () => {
    const view = await call('GET') as { targets: Array<{ targetToken: string; displayName: string }> };
    const token = view.targets.find((item) => item.displayName === NAMES[FRIEND])?.targetToken;
    const first = { targetToken: token, expectedUpdatedAt: null, consentToUseAsClue: false, answers: { funnyHabit: 'likes board games', memorableMoment: '', insideJoke: '', groupAssociation: '' } };
    const saved = await call('PUT', '/responses', HOST, first) as { responses: Array<{ updatedAt?: string }> };
    await expect(call('PUT', '/responses', HOST, first)).rejects.toMatchObject({ status: 409, code: 'FRIENDSHIP_RESPONSE_CHANGED' });
    await call('PUT', '/responses', HOST, { ...first, expectedUpdatedAt: saved.responses[0]?.updatedAt, answers: { ...first.answers, funnyHabit: 'likes quiet board games' } });
    await expect(call('PUT', '/responses', HOST, { ...first, expectedUpdatedAt: saved.responses[0]?.updatedAt })).rejects.toMatchObject({ status: 409, code: 'FRIENDSHIP_RESPONSE_CHANGED' });

    await (await import('../src/modules/events/matching.handler')).handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
    await handleRevealParty(makeEvent('POST', `/events/${eventId}/reveal-party/start`, HOST, {}, { eventId }));
    await expect(call('PUT', '/consent', HOST, { consentToBeDescribed: true })).rejects.toMatchObject({ status: 409, code: 'FRIENDSHIP_QUESTIONNAIRE_LOCKED' });
    await expect(call('PUT', '/responses', HOST, { ...first, expectedUpdatedAt: null })).rejects.toMatchObject({ status: 409, code: 'FRIENDSHIP_QUESTIONNAIRE_LOCKED' });
  });

  it('does not let an organizer who is not an event participant read or write responses', async () => {
    await expect(call('GET', '', 'not-joined-organizer')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('PUT', '/responses', 'not-joined-organizer', { targetToken: targetToken(eventId, FRIEND), expectedUpdatedAt: null, consentToUseAsClue: true, answers: {} })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });
});
