import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const envBefore = {
  STAGE: process.env.STAGE,
  LOCAL_TEST_MODE: process.env.LOCAL_TEST_MODE,
  LOCAL_COGNITO_AUTH: process.env.LOCAL_COGNITO_AUTH,
  NODE_ENV: process.env.NODE_ENV,
  MAIN_TABLE_NAME: process.env.MAIN_TABLE_NAME,
  VAULT_TABLE_NAME: process.env.VAULT_TABLE_NAME,
  COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID,
  COGNITO_CLIENT_ID: process.env.COGNITO_CLIENT_ID,
  AWS_REGION: process.env.AWS_REGION,
};
process.env.STAGE = 'local';
process.env.LOCAL_TEST_MODE = '1';
process.env.LOCAL_COGNITO_AUTH = '1';
process.env.NODE_ENV = 'test';
process.env.MAIN_TABLE_NAME = 'sss-local-main';
process.env.VAULT_TABLE_NAME = 'sss-local-vault';
process.env.COGNITO_USER_POOL_ID = 'ap-southeast-2_testpool';
process.env.COGNITO_CLIENT_ID = 'test-browser-client';
process.env.AWS_REGION = 'ap-southeast-2';

const [{ createLocalServer }, { LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE }, { setDynamoClientForTests }] = await Promise.all([
  import('../src/local'),
  import('../src/shared/local-document-store'),
  import('../src/shared/dynamo'),
]);

type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

describe('local application integration', () => {
  let server: ReturnType<typeof createLocalServer>;
  let base = '';
  let directory = '';
  let dataPath = '';

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sss-local-api-'));
    dataPath = join(directory, 'secret-santa.json');
    const store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
    server = createLocalServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Local API did not start.');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const request = async <T>(path: string, options: { method?: string; token?: string; body?: unknown } = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    return { status: response.status, body: await response.json() as Envelope<T> };
  };

  const signIn = async (accountId: string) => {
    const result = await request<{ token: string; user: { userId: string; email: string } }>('/__local/auth/sign-in', { method: 'POST', body: { accountId } });
    expect(result.status).toBe(200);
    if (!result.body.ok) throw new Error(result.body.error.message);
    return result.body.data;
  };

  it('accepts verified Cognito tokens in opt-in local JSON mode without dropping local accounts', async () => {
    const issuer = 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_testpool';
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const publicJwk = { ...await exportJWK(publicKey), kid: 'local-cognito-integration', alg: 'RS256', use: 'sig' };
    const jwksUrl = `${issuer}/.well-known/jwks.json`;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === jwksUrl) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const token = await new SignJWT({
        token_use: 'access',
        client_id: 'test-browser-client',
        scope: 'aws.cognito.signin.user.admin',
        email: 'cognito-user@example.test',
        name: 'Cognito User',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'local-cognito-integration' })
        .setIssuer(issuer)
        .setSubject('cognito-user-123')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey);

      const result = await request<{ id: string; email: string; name: string }>('/me', { token });
      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({ ok: true, data: {
        id: 'cognito-user-123', email: 'cognito-user@example.test', name: 'Cognito User',
      } });
      expect((await request('/__local/auth/accounts')).status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('runs profile, event, join, participant and private questionnaire workflows through existing routes', async () => {
    const accounts = await request<{ accounts: Array<{ accountId: string; email: string }> }>('/__local/auth/accounts');
    expect(accounts.body).toMatchObject({ ok: true, data: { accounts: [
      { accountId: 'organizer', email: 'organizer@test.local' },
      { accountId: 'participant1', email: 'participant1@test.local' },
      { accountId: 'participant2', email: 'participant2@test.local' },
    ] } });

    expect((await request('/orgs')).status).toBe(401);
    const participant1 = await signIn('participant1');
    const profile = await request<{ email: string }>('/me/profile', { token: participant1.token });
    expect(profile.body).toMatchObject({ ok: true, data: { email: 'participant1@test.local' } });
    const profileUpdate = await request<{ department: string }>('/me/profile', { method: 'PATCH', token: participant1.token, body: { department: 'Local QA' } });
    expect(profileUpdate.body).toMatchObject({ ok: true, data: { department: 'Local QA' } });

    const forbiddenEventCreate = await request('/orgs/local-demo-org/events', {
      method: 'POST', token: participant1.token,
      body: { name: 'Not allowed', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 1, maxBudget: 10 },
    });
    expect(forbiddenEventCreate.status).toBe(403);

    const answers = await request<{ answers: { interests: string[]; schemaVersion: number } }>('/orgs/local-demo-org/events/local-demo-event/questionnaire/me', {
      method: 'PUT', token: participant1.token, body: { schemaVersion: 2, interests: ['Reading'], preferredGiftCategories: ['Books and stationery'], favouriteColours: ['Green'], giftCategoriesToAvoid: ['Perfumes'], hobbies: ['Gardening'], additionalInformation: 'Tea and books', customAnswers: {} },
    });
    expect(answers.body).toMatchObject({ ok: true, data: { answers: { schemaVersion: 2, interests: ['Reading'], additionalInformation: 'Tea and books' } } });
    expect((await request('/__local/auth/sign-out', { method: 'POST', token: participant1.token })).body).toMatchObject({ ok: true, data: { signedOut: true } });
    expect((await request('/__local/auth/session', { token: participant1.token })).status).toBe(401);

    const organizer = await signIn('organizer');
    const eventInvitation = await request<{ inviteCode: string }>('/orgs/local-demo-org/events/local-demo-event/invite', {
      method: 'POST', token: organizer.token, body: {},
    });
    expect(eventInvitation.body.ok).toBe(true);
    if (!eventInvitation.body.ok) throw new Error(eventInvitation.body.error.message);

    const participant2 = await signIn('participant2');
    const orgInvitation = await request('/orgs/invitations/accept', {
      method: 'POST', token: participant2.token, body: { orgId: 'local-demo-org', inviteId: 'local-org-invite-p2' },
    });
    expect(orgInvitation.body).toMatchObject({ ok: true, data: { orgId: 'local-demo-org', userId: 'local-participant-2', role: 'participant' } });
    const joined = await request('/events/join', { method: 'POST', token: participant2.token, body: { inviteCode: eventInvitation.body.data.inviteCode } });
    expect(joined.body).toMatchObject({ ok: true, data: { eventId: 'local-demo-event', joined: true } });
    const privateAnswers = await request<{ answers: unknown }>('/orgs/local-demo-org/events/local-demo-event/questionnaire/me', { token: participant2.token });
    expect(privateAnswers.body).toMatchObject({ ok: true, data: { answers: null } });

    expect((await request('/__local/auth/sign-out', { method: 'POST', token: participant2.token })).body).toMatchObject({ ok: true, data: { signedOut: true } });
    expect((await request('/__local/auth/session', { token: participant2.token })).status).toBe(401);
    const createdEvent = await request<{ id: string }>('/orgs/local-demo-org/events', {
      method: 'POST', token: organizer.token,
      body: { name: 'New local event', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 100, maxBudget: 500 },
    });
    expect(createdEvent.status).toBe(200);
    expect(createdEvent.body).toMatchObject({ ok: true, data: { name: 'New local event', status: 'open' } });

    const organizerCannotReadPrivateAnswers = await request('/orgs/local-demo-org/events/local-demo-event/questionnaire/me', { token: organizer.token });
    expect(organizerCannotReadPrivateAnswers.status).toBe(403);
    const participants = await request<{ participants: Array<{ userId: string; questionnaireStatus: string }> }>(
      '/orgs/local-demo-org/events/local-demo-event/participants', { token: organizer.token },
    );
    expect(participants.body).toMatchObject({ ok: true, data: { participants: expect.arrayContaining([
      expect.objectContaining({ userId: 'local-participant-1', questionnaireStatus: 'SUBMITTED' }),
      expect.objectContaining({ userId: 'local-participant-2', questionnaireStatus: 'NOT_STARTED' }),
    ]) } });

    const afterRestart = new LocalDocumentStore(dataPath);
    const persisted = await afterRestart.send(new GetCommand({ TableName: LOCAL_VAULT_TABLE, Key: { PK: 'EVENT#local-demo-event', SK: 'PRIVATE#local-participant-1' } })) as { Item?: { answers?: { schemaVersion?: number; additionalInformation?: string } } };
    expect(persisted.Item?.answers).toMatchObject({ schemaVersion: 2, additionalInformation: 'Tea and books' });
    const savedProfile = await afterRestart.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: 'USER#local-participant-1', SK: 'PROFILE' } })) as { Item?: { department?: string } };
    expect(savedProfile.Item?.department).toBe('Local QA');
  });
});
