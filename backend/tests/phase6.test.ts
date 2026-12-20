import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_MATCHING_PARTICIPANTS } from '../src/modules/events/matching-algorithm';

const envBefore = {
  STAGE: process.env.STAGE,
  LOCAL_TEST_MODE: process.env.LOCAL_TEST_MODE,
  NODE_ENV: process.env.NODE_ENV,
  MAIN_TABLE_NAME: process.env.MAIN_TABLE_NAME,
  VAULT_TABLE_NAME: process.env.VAULT_TABLE_NAME,
};

process.env.STAGE = 'local';
process.env.LOCAL_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const [
  { dynamo, setDynamoClientForTests },
  { LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE },
  { handleParticipants },
  { handleMatching },
  { manageEvents },
  { DynamoMatchingRepository, DRAW_LEASE_MS },
  { DynamoParticipantRepository },
  { MatchingService },
] = await Promise.all([
  import('../src/shared/dynamo'),
  import('../src/shared/local-document-store'),
  import('../src/modules/events/participants.handler'),
  import('../src/modules/events/matching.handler'),
  import('../src/modules/events/manage.handler'),
  import('../src/modules/events/matching.repository'),
  import('../src/modules/events/participant.repository'),
  import('../src/modules/events/matching.service'),
]);

const makeEvent = (options: {
  method: string;
  path: string;
  params?: Record<string, string>;
  body?: unknown;
  sub?: string;
  groups?: string[];
}): APIGatewayProxyEventV2 => ({
  rawPath: options.path,
  pathParameters: options.params,
  body: options.body === undefined ? undefined : JSON.stringify(options.body),
  requestContext: {
    http: { method: options.method },
    authorizer: {
      jwt: {
        claims: {
          sub: options.sub ?? 'local-organizer',
          'cognito:groups': options.groups ?? [],
        },
      },
    },
  },
} as unknown as APIGatewayProxyEventV2);

describe('Phase 6: participant names, restrictions, matching, reveal, and safe deletion', () => {
  let directory = '';
  let dataPath = '';
  let store: InstanceType<typeof LocalDocumentStore>;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sss-phase6-'));
    dataPath = join(directory, 'secret-santa.json');
  });

  beforeEach(async () => {
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const seedEventWithParticipants = async (eventId: string, participantIds: string[], status = 'open') => {
    const now = new Date().toISOString();
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`,
        SK: 'META',
        GSI1PK: 'ORG#local-demo-org',
        GSI1SK: `EVENT#2099-12-25#${eventId}`,
        entityType: 'EVENT',
        id: eventId,
        orgId: 'local-demo-org',
        ownerUserId: 'local-organizer',
        name: 'Phase 6 Exchange',
        description: '',
        eventDate: '2099-12-25',
        participationDeadline: '2099-12-20',
        minBudget: 500,
        maxBudget: 1500,
        rules: '',
        status,
        revision: 0,
        participantVersion: participantIds.length,
        exclusionVersion: 0,
        createdAt: now,
        updatedAt: now,
      },
    }));
    for (const userId of participantIds) {
      await store.send(new PutCommand({
        TableName: LOCAL_MAIN_TABLE,
        Item: {
          PK: `EVENT#${eventId}`,
          SK: `PARTICIPANT#${userId}`,
          entityType: 'EVENT_PARTICIPANT',
          userId,
          joinedAt: now,
          questionnaireStatus: 'NOT_STARTED',
        },
      }));
    }
  };

  it('resolves missing participant displayName from USER#PROFILE without exposing email', async () => {
    const eventId = 'evt-names';
    await seedEventWithParticipants(eventId, ['cognito-a', 'cognito-b', 'cognito-c', 'cognito-d']);
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: 'USER#cognito-a', SK: 'PROFILE', userId: 'cognito-a',
        name: 'Aarav Mehta', email: 'aarav@private.example', notificationsEnabled: true,
      },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: 'USER#cognito-b', SK: 'PROFILE', userId: 'cognito-b',
        email: 'noname@private.example', notificationsEnabled: true,
      },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: { PK: 'USER#cognito-c', SK: 'PROFILE', userId: 'cognito-c', name: 'Profile C', notificationsEnabled: true },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: { PK: 'USER#cognito-d', SK: 'PROFILE', userId: 'cognito-d', name: 'Profile D', email: 'private-d@example.com', notificationsEnabled: true },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'PARTICIPANT#cognito-c', entityType: 'EVENT_PARTICIPANT',
        userId: 'cognito-c', displayName: 'Participant C', joinedAt: new Date().toISOString(), questionnaireStatus: 'NOT_STARTED',
      },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'PARTICIPANT#cognito-d', entityType: 'EVENT_PARTICIPANT',
        userId: 'cognito-d', displayName: 'Event participant', joinedAt: new Date().toISOString(), questionnaireStatus: 'NOT_STARTED',
      },
    }));

    const participantView = await handleParticipants(makeEvent({
      method: 'GET',
      path: `/orgs/local-demo-org/events/${eventId}/participants`,
      params: { orgId: 'local-demo-org', eventId },
      sub: 'cognito-a',
    }));
    expect(participantView).toEqual({
      participants: expect.arrayContaining([
        { displayName: 'Aarav Mehta' },
        { displayName: 'Event participant' },
        { displayName: 'Participant C' },
        { displayName: 'Profile D' },
      ]),
    });
    expect(JSON.stringify(participantView)).not.toMatch(/private.*example|cognito-[a-d]|userId|questionnaireStatus/);

    const hostView = await handleParticipants(makeEvent({
      method: 'GET',
      path: `/orgs/local-demo-org/events/${eventId}/participants`,
      params: { orgId: 'local-demo-org', eventId },
      sub: 'local-organizer',
    }));
    expect(hostView).toMatchObject({
      participants: [
        expect.objectContaining({ userId: 'cognito-a', displayName: 'Aarav Mehta' }),
        expect.objectContaining({ userId: 'cognito-b' }),
        expect.objectContaining({ userId: 'cognito-c', displayName: 'Participant C' }),
        expect.objectContaining({ userId: 'cognito-d', displayName: 'Profile D' }),
      ],
    });
    expect(JSON.stringify(hostView)).not.toMatch(/private.*example/);
  });

  it('enforces end-to-end restrictions, matching, privacy, status preservation, and roster lock', async () => {
    const eventId = 'evt-full-flow';
    await seedEventWithParticipants(eventId, ['local-participant-1', 'local-participant-2', 'user-3', 'user-4']);
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'PARTICIPANT#local-participant-1', entityType: 'EVENT_PARTICIPANT',
        userId: 'local-participant-1', displayName: 'Event participant', joinedAt: new Date().toISOString(), questionnaireStatus: 'NOT_STARTED',
      },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: { PK: 'USER#user-3', SK: 'PROFILE', userId: 'user-3', name: 'Local Participant 3', email: 'p3@test.local', notificationsEnabled: true },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: { PK: 'USER#user-4', SK: 'PROFILE', userId: 'user-4', name: 'Local Participant 4', email: 'p4@test.local', notificationsEnabled: true },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_VAULT_TABLE,
      Item: { PK: `EVENT#${eventId}`, SK: 'PRIVATE#local-participant-1', answers: { secret: 'should never appear' } },
    }));

    // Non-manager cannot view or modify restrictions or generate matching.
    await expect(handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    }))).rejects.toMatchObject({ status: 403 });
    await expect(handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/matching/generate`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    }))).rejects.toMatchObject({ status: 403 });

    // Host adds mutual exclusion between participant 1 and 2.
    const added = await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'local-participant-2', mutual: true },
    })) as { restrictions: Array<{ giverUserId: string; excludedUserId: string }> };
    expect(added.restrictions).toHaveLength(2);

    // Impossible restriction (P1 blocked from P2, P3, and P4) fails cleanly without activating a draw.
    await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'user-3', mutual: false },
    }));
    await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'user-4', mutual: false },
    }));
    await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'local-organizer', mutual: false },
    }));
    await expect(handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/matching/generate`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }))).rejects.toMatchObject({ status: 409, code: 'MATCHING_IMPOSSIBLE' });

    // Remove blocking restrictions and generate.
    await handleMatching(makeEvent({
      method: 'DELETE', path: `/orgs/local-demo-org/events/${eventId}/restrictions/local-participant-1/user-3`,
      params: { orgId: 'local-demo-org', eventId, giverUserId: 'local-participant-1', excludedUserId: 'user-3' },
      sub: 'local-organizer',
    }));
    await handleMatching(makeEvent({
      method: 'DELETE', path: `/orgs/local-demo-org/events/${eventId}/restrictions/local-participant-1/user-4`,
      params: { orgId: 'local-demo-org', eventId, giverUserId: 'local-participant-1', excludedUserId: 'user-4' },
      sub: 'local-organizer',
    }));
    await handleMatching(makeEvent({
      method: 'DELETE', path: `/orgs/local-demo-org/events/${eventId}/restrictions/local-participant-1/local-organizer`,
      params: { orgId: 'local-demo-org', eventId, giverUserId: 'local-participant-1', excludedUserId: 'local-organizer' },
      sub: 'local-organizer',
    }));

    const generated = await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/matching/generate`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }));
    expect(generated).toMatchObject({ generated: true, drawInProgress: false, participantCount: 5, exclusionCount: 2, canGenerate: false });
    expect(JSON.stringify(generated)).not.toMatch(/recipientUserId|activeDrawId|drawAttemptId/);
    await manageEvents(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/reveal/start`,
      params: { orgId: 'local-demo-org', eventId, action: 'start' }, sub: 'local-organizer',
    }));

    // Event status remains 'open'.
    const meta = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' } }))) as { Item?: Record<string, unknown> };
    expect(meta.Item?.status).toBe('open');
    expect(typeof meta.Item?.activeDrawId).toBe('string');

    // Duplicate generation is rejected.
    await expect(handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/matching/generate`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }))).rejects.toMatchObject({ status: 409, code: 'MATCHING_ALREADY_EXISTS' });

    // Roster & restrictions are locked by activeDrawId.
    await expect(handleParticipants(makeEvent({
      method: 'DELETE', path: `/orgs/local-demo-org/events/${eventId}/participants/user-3`,
      params: { orgId: 'local-demo-org', eventId, userId: 'user-3' }, sub: 'local-organizer',
    }))).rejects.toMatchObject({ status: 409, code: 'EVENT_MATCHED' });
    await expect(handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'user-3' },
    }))).rejects.toMatchObject({ status: 409, code: 'EVENT_MATCHED' });
    await expect(manageEvents(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/invite`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }))).rejects.toMatchObject({ status: 409, code: 'EVENT_MATCHED' });

    // The Host was backfilled into this legacy no-draw event and can see only their own assignment.
    await expect(handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }))).resolves.toMatchObject({ eventId });

    // Each joined participant gets ONLY safe display name + event details.
    const views = await Promise.all(['local-participant-1', 'local-participant-2', 'user-3', 'user-4', 'local-organizer'].map((sub) =>
      handleMatching(makeEvent({
        method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
        params: { orgId: 'local-demo-org', eventId }, sub,
      })),
    )) as Array<Record<string, unknown>>;

    expect(views.map((view) => view.recipientDisplayName).sort()).toEqual([
      'Local Organizer',
      'Local Participant 1',
      'Local Participant 2',
      'Local Participant 3',
      'Local Participant 4',
    ]);
    expect(views[0]?.recipientDisplayName).not.toBe('Local Participant 1');
    expect(views[0]?.recipientDisplayName).not.toBe('Local Participant 2');
    expect(views[1]?.recipientDisplayName).not.toBe('Local Participant 2');
    expect(views[1]?.recipientDisplayName).not.toBe('Local Participant 1');
    for (const view of views) {
      expect(Object.keys(view).sort()).toEqual([
        'currency', 'eventDate', 'eventId', 'eventName', 'generatedAt', 'maxBudget', 'minBudget', 'recipientDisplayName', 'recipientQuestionnaireStatus',
      ]);
      expect(view.recipientQuestionnaireStatus).toBe('NOT_COMPLETED');
      expect(JSON.stringify(view)).not.toMatch(/test\.local|secret|recipientUserId/);
    }
  });

  it('shares recipient gift preferences only with explicit consent on the private reveal', async () => {
    const eventId = 'evt-consented-gift-preferences';
    await seedEventWithParticipants(eventId, ['local-participant-1', 'local-participant-2']);
    await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/restrictions`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
      body: { giverUserId: 'local-participant-1', excludedUserId: 'local-organizer', mutual: false },
    }));
    const privateNote = 'private custom answer';
    const answers = {
      schemaVersion: 2 as const,
      interests: ['Reading'],
      preferredGiftCategories: [],
      favouriteColours: [],
      giftCategoriesToAvoid: [],
      hobbies: [],
      additionalInformation: '',
      customAnswers: { '58e7c5b1-45dd-4d34-bc49-21d8e64a37bf': privateNote },
      consentToShareGiftPreferences: false,
    };

    await handleMatching(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/matching/generate`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }));
    await manageEvents(makeEvent({
      method: 'POST', path: `/orgs/local-demo-org/events/${eventId}/reveal/start`,
      params: { orgId: 'local-demo-org', eventId, action: 'start' }, sub: 'local-organizer',
    }));

    const withheld = await handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    })) as Record<string, unknown>;
    expect(withheld.recipientQuestionnaireStatus).toBe('NOT_COMPLETED');
    expect(withheld).not.toHaveProperty('recipientQuestionnaire');
    expect(JSON.stringify(withheld)).not.toContain(privateNote);

    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'PARTICIPANT#local-participant-2', entityType: 'EVENT_PARTICIPANT',
        userId: 'local-participant-2', joinedAt: new Date().toISOString(), questionnaireStatus: 'SUBMITTED',
      },
    }));
    const missingStoredAnswers = await handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    })) as Record<string, unknown>;
    expect(missingStoredAnswers.recipientQuestionnaireStatus).toBe('UNAVAILABLE');

    await store.send(new PutCommand({
      TableName: LOCAL_VAULT_TABLE,
      Item: { PK: `EVENT#${eventId}`, SK: 'PRIVATE#local-participant-2', entityType: 'PRIVATE_QUESTIONNAIRE', eventId, userId: 'local-participant-2', answers },
    }));
    const notShared = await handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    })) as Record<string, unknown>;
    expect(notShared.recipientQuestionnaireStatus).toBe('NOT_SHARED');
    expect(notShared).not.toHaveProperty('recipientQuestionnaire');

    const participantList = await handleParticipants(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/participants`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    }));
    expect(JSON.stringify(participantList)).not.toContain(privateNote);
    const organizerDashboard = await manageEvents(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/manage`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }));
    expect(JSON.stringify(organizerDashboard)).not.toContain(privateNote);
    await expect(handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }))).resolves.toMatchObject({ eventId });

    await store.send(new PutCommand({
      TableName: LOCAL_VAULT_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'PRIVATE#local-participant-2', entityType: 'PRIVATE_QUESTIONNAIRE', eventId,
        userId: 'local-participant-2', answers: { ...answers, consentToShareGiftPreferences: true },
      },
    }));
    const shared = await handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    })) as Record<string, unknown>;
    expect(shared.recipientQuestionnaireStatus).toBe('SHARED');
    expect(shared).toMatchObject({
      recipientQuestionnaire: {
        interests: ['Reading'],
        consentToShareGiftPreferences: true,
        customAnswers: { '58e7c5b1-45dd-4d34-bc49-21d8e64a37bf': privateNote },
      },
    });
    expect(Object.keys(shared)).not.toContain('recipientUserId');
    expect(JSON.stringify(shared)).not.toMatch(/local-participant|test\.local|email/);

    const privateListAfterConsent = await handleParticipants(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/participants`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    }));
    const organizerViewAfterConsent = await manageEvents(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/manage`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-organizer',
    }));
    expect(JSON.stringify(privateListAfterConsent)).not.toContain(privateNote);
    expect(JSON.stringify(organizerViewAfterConsent)).not.toContain(privateNote);
  });

  it('reports questionnaire storage read failures separately from a recipient declining consent', async () => {
    const matchingRepository = {
      getActiveAssignment: vi.fn().mockResolvedValue({
        eventId: 'evt-read-error', drawId: 'draw-1', giverUserId: 'giver', recipientUserId: 'recipient', createdAt: new Date().toISOString(),
      }),
    } as unknown as InstanceType<typeof DynamoMatchingRepository>;
    const participantRepository = {
      get: vi.fn().mockResolvedValue({ userId: 'recipient', questionnaireStatus: 'SUBMITTED' }),
      getProfileNames: vi.fn().mockResolvedValue(new Map([['recipient', 'Recipient']])),
    } as unknown as InstanceType<typeof DynamoParticipantRepository>;
    const questionnaireService = { getAnswers: vi.fn().mockRejectedValue(new Error('storage read failed')) };
    const service = new MatchingService(matchingRepository, participantRepository, undefined, questionnaireService);
    const assignment = await service.getMyAssignment('evt-read-error', {
      activeDrawId: 'draw-1', name: 'Test Exchange',
    }, 'giver');
    expect(assignment.recipientQuestionnaireStatus).toBe('UNAVAILABLE');
    expect(assignment).not.toHaveProperty('recipientQuestionnaire');
  });

  it('returns only the signed-in participant questionnaire completion status', async () => {
    const eventId = 'evt-own-questionnaire-status';
    await seedEventWithParticipants(eventId, ['local-participant-1']);
    const self = await handleParticipants(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/participants/me`,
      params: { orgId: 'local-demo-org', eventId, userId: 'me' }, sub: 'local-participant-1',
    }));
    expect(self).toMatchObject({ questionnaireStatus: 'NOT_STARTED' });
    expect(JSON.stringify(self)).not.toMatch(/answers|email|questionnaireUpdatedAt/);
  });

  it('enforces MAX_MATCHING_PARTICIPANTS = 200 at the service boundary before acquiring a lock', async () => {
    const matchingRepo = new DynamoMatchingRepository(LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE);
    const participantRepo = new DynamoParticipantRepository(LOCAL_MAIN_TABLE);
    const acquireSpy = vi.spyOn(matchingRepo, 'acquireDrawLock');
    vi.spyOn(participantRepo, 'list').mockResolvedValue(
      Array.from({ length: MAX_MATCHING_PARTICIPANTS + 1 }, (_, i) => ({ userId: `u-${i}`, joinedAt: '2026-01-01T00:00:00Z' })),
    );
    const service = new MatchingService(matchingRepo, participantRepo);
    await expect(service.generateMatching('evt-big', { id: 'evt-big', orgId: 'org-1' }))
      .rejects.toMatchObject({ status: 400, code: 'TOO_MANY_PARTICIPANTS' });
    expect(acquireSpy).not.toHaveBeenCalled();
  });

  it('prevents an expired lease holder from activating or releasing a newer attempt lock', async () => {
    const eventId = 'evt-lease';
    await seedEventWithParticipants(eventId, ['local-participant-1', 'local-participant-2']);
    const matchingRepo = new DynamoMatchingRepository(LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE);
    const t0 = 1_000_000;

    // Attempt 1 acquires lock and stalls past lease expiry.
    const lock1 = await matchingRepo.acquireDrawLock(eventId, 'draw-old', t0, t0 + DRAW_LEASE_MS);
    expect(lock1).toEqual({ status: 'acquired', participantVersion: 2, exclusionVersion: 0 });

    // Stale attempt 1 cannot activate after its own lease expires even before attempt 2 starts.
    await expect(matchingRepo.activateDraw({
      eventId, drawId: 'draw-old', nowMs: t0 + DRAW_LEASE_MS + 1,
      participantCount: 2, expectedParticipantVersion: lock1.participantVersion,
      expectedExclusionVersion: lock1.exclusionVersion, generatedAt: new Date(t0).toISOString(),
    })).rejects.toMatchObject({ name: 'ConditionalCheckFailedException' });

    // Attempt 2 legitimately takes over expired lease.
    const t1 = t0 + DRAW_LEASE_MS + 5;
    await matchingRepo.acquireDrawLock(eventId, 'draw-new', t1, t1 + DRAW_LEASE_MS);

    // Older attempt 1 releasing lock MUST NOT clear attempt 2's lock.
    await matchingRepo.releaseDrawLock(eventId, 'draw-old');
    const afterRelease = (await store.send(new GetCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    }))) as { Item?: Record<string, unknown> };
    expect(afterRelease.Item?.drawInProgress).toBe(true);
    expect(afterRelease.Item?.drawAttemptId).toBe('draw-new');

    // Attempt 2 succeeds activating.
    await matchingRepo.activateDraw({
      eventId, drawId: 'draw-new', nowMs: t1 + 10,
      participantCount: 2, expectedParticipantVersion: 2,
      expectedExclusionVersion: 0, generatedAt: new Date(t1).toISOString(),
    });
    const afterActivate = (await store.send(new GetCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    }))) as { Item?: Record<string, unknown> };
    expect(afterActivate.Item?.activeDrawId).toBe('draw-new');
    expect(afterActivate.Item?.drawInProgress).toBe(false);
  });

  it('rejects activation when participantVersion changes mid-generation and keeps staged rows inaccessible', async () => {
    const eventId = 'evt-stale-roster';
    await seedEventWithParticipants(eventId, ['local-participant-1', 'local-participant-2']);
    const matchingRepo = new DynamoMatchingRepository(LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE);
    const now = Date.now();
    const lock = await matchingRepo.acquireDrawLock(eventId, 'draw-stale', now, now + DRAW_LEASE_MS);

    // Write staged rows directly under 'draw-stale'.
    await matchingRepo.writeStagedAssignments(eventId, 'draw-stale', [
      { giverUserId: 'local-participant-1', recipientUserId: 'local-participant-2' },
      { giverUserId: 'local-participant-2', recipientUserId: 'local-participant-1' },
    ], new Date(now).toISOString());

    // Simulate roster mutation incrementing participantVersion.
    await store.send(new TransactWriteCommand({
      TransactItems: [{
        Update: {
          TableName: LOCAL_MAIN_TABLE,
          Key: { PK: `EVENT#${eventId}`, SK: 'META' },
          UpdateExpression: 'SET #participantVersion = if_not_exists(#participantVersion, :zero) + :one',
          ExpressionAttributeNames: { '#participantVersion': 'participantVersion' },
          ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
        },
      }],
    }));

    await expect(matchingRepo.activateDraw({
      eventId, drawId: 'draw-stale', nowMs: now + 10,
      participantCount: 2, expectedParticipantVersion: lock.participantVersion,
      expectedExclusionVersion: lock.exclusionVersion, generatedAt: new Date(now).toISOString(),
    })).rejects.toMatchObject({ name: 'ConditionalCheckFailedException' });

    // Staged assignment MUST NOT be retrievable via the API.
    await expect(handleMatching(makeEvent({
      method: 'GET', path: `/orgs/local-demo-org/events/${eventId}/assignment/me`,
      params: { orgId: 'local-demo-org', eventId }, sub: 'local-participant-1',
    }))).rejects.toMatchObject({ status: 404, code: 'MATCHING_NOT_GENERATED' });
  });

  it('allows deleting a draft event that has exclusions without deleting Vault records', async () => {
    const eventId = 'evt-delete-exclusions';
    await seedEventWithParticipants(eventId, [], 'draft');
    await store.send(new PutCommand({
      TableName: LOCAL_MAIN_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'EXCLUSION#a#b',
        entityType: 'EVENT_EXCLUSION', eventId, giverUserId: 'a', excludedUserId: 'b',
        createdAt: new Date().toISOString(),
      },
    }));
    await store.send(new PutCommand({
      TableName: LOCAL_VAULT_TABLE,
      Item: {
        PK: `EVENT#${eventId}`, SK: 'ASSIGNMENT#aborted-draw#a',
        entityType: 'EVENT_ASSIGNMENT', eventId, drawId: 'aborted-draw', giverUserId: 'a', recipientUserId: 'b',
      },
    }));

    const deleted = await manageEvents(makeEvent({
      method: 'DELETE',
      path: `/orgs/local-demo-org/events/${eventId}/manage`,
      params: { orgId: 'local-demo-org', eventId },
      sub: 'local-organizer',
    }));
    expect(deleted).toEqual({ id: eventId, deleted: true });

    const remainingExclusion = (await store.send(new GetCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'EXCLUSION#a#b' },
    }))) as { Item?: unknown };
    expect(remainingExclusion.Item).toBeUndefined();

    // Inactive unactivated Vault assignment row intentionally remains orphaned.
    const orphanedAssignment = (await store.send(new GetCommand({
      TableName: LOCAL_VAULT_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'ASSIGNMENT#aborted-draw#a' },
    }))) as { Item?: unknown };
    expect(orphanedAssignment.Item).toBeDefined();
  });

  it('increments participantVersion when removing a participant', async () => {
    const eventId = 'evt-remove-version';
    await seedEventWithParticipants(eventId, ['local-participant-1', 'local-participant-2']);
    await handleParticipants(makeEvent({
      method: 'DELETE',
      path: `/orgs/local-demo-org/events/${eventId}/participants/local-participant-2`,
      params: { orgId: 'local-demo-org', eventId, userId: 'local-participant-2' },
      sub: 'local-organizer',
    }));
    const meta = (await store.send(new GetCommand({
      TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    }))) as { Item?: Record<string, unknown> };
    expect(meta.Item?.participantVersion).toBe(3);
  });
});
