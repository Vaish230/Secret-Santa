import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dynamo } from '../src/shared/dynamo';
import { handleParticipants } from '../src/modules/events/participants.handler';
import { handleQuestionnaire } from '../src/modules/events/questionnaire.handler';
import { manageEvents } from '../src/modules/events/manage.handler';
import { QuestionnaireService } from '../src/modules/events/questionnaire.service';
import { DynamoQuestionnaireRepository } from '../src/modules/events/questionnaire.repository';
import { AppError } from '../src/shared/http';
import type { EventQuestionnaireAnswers } from '@sss/shared';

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
    authorizer: { jwt: { claims: {
      sub: options.sub ?? 'participant-a',
      email: 'participant@example.com',
      name: 'Participant A',
      'cognito:groups': options.groups ?? [],
    } } },
  },
} as unknown as APIGatewayProxyEventV2);

const eventRecord = { id: 'event-1', orgId: 'org-1', ownerUserId: 'organizer-a', customQuestions: [{ id: '123e4567-e89b-42d3-a456-426614174002', prompt: 'Anything else?', type: 'short-text', required: false }] };
const questionnaireRoute = '/orgs/org-1/events/event-1/questionnaire';
const emptyAnswers: Omit<EventQuestionnaireAnswers, 'updatedAt' | 'legacyAnswers'> = { schemaVersion: 2, interests: [], preferredGiftCategories: [], favouriteColours: [], giftCategoriesToAvoid: [], hobbies: [], additionalInformation: '', customAnswers: {}, consentToShareGiftPreferences: false };

describe('Phase 5 participant and questionnaire APIs', () => {
  const originalMain = process.env.MAIN_TABLE_NAME;
  const originalVault = process.env.VAULT_TABLE_NAME;
  afterEach(() => {
    vi.restoreAllMocks();
    if (originalMain === undefined) delete process.env.MAIN_TABLE_NAME;
    else process.env.MAIN_TABLE_NAME = originalMain;
    if (originalVault === undefined) delete process.env.VAULT_TABLE_NAME;
    else process.env.VAULT_TABLE_NAME = originalVault;
  });

  it('stores a submitted questionnaire in Vault and completion metadata in Main transactionally', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({} as never);
    const result = await handleQuestionnaire(makeEvent({ method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' }, body: {
      ...emptyAnswers, interests: ['Reading'], favouriteColours: ['Green'], hobbies: ['Gardening'],
      additionalInformation: 'No rush', customAnswers: { '123e4567-e89b-42d3-a456-426614174002': 'Reusable items' },
    } }));
    const transaction = send.mock.calls[3]?.[0];
    expect(transaction).toBeInstanceOf(TransactWriteCommand);
    expect((transaction as TransactWriteCommand).input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Put: expect.objectContaining({ TableName: 'vault', Item: expect.objectContaining({ PK: 'EVENT#event-1', SK: 'PRIVATE#participant-a', userId: 'participant-a' }) }) }),
      expect.objectContaining({ Update: expect.objectContaining({ TableName: 'main', Key: { PK: 'EVENT#event-1', SK: 'PARTICIPANT#participant-a' }, ExpressionAttributeValues: expect.objectContaining({ ':status': 'SUBMITTED' }) }) }),
    ]));
    expect(result).toMatchObject({ answers: { schemaVersion: 2, interests: ['Reading'], favouriteColours: ['Green'], customAnswers: { '123e4567-e89b-42d3-a456-426614174002': 'Reusable items' } } });
  });

  it('rejects a missing required custom questionnaire answer without writing private data', async () => {
    const send = vi.spyOn(dynamo, 'send');
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, customAnswers: {} }, [{ id: 'question-required', prompt: 'What should your Santa know?', type: 'short-text', required: true }]))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR', message: 'Answer the required question: What should your Santa know?' } satisfies Partial<AppError>);
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only answer to a required custom question', async () => {
    const send = vi.spyOn(dynamo, 'send');
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, customAnswers: { 'question-required': '   ' } }, [{ id: 'question-required', prompt: 'Favorite snack?', type: 'short-text', required: true }]))
      .rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects unknown custom question ids instead of discarding submitted answers', async () => {
    const send = vi.spyOn(dynamo, 'send');
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, customAnswers: { 'question-required': 'Something thoughtful', 'unknown-question': 'reject me' } }, [{ id: 'question-required', prompt: 'What should your Santa know?', type: 'short-text', required: true }])).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(send).not.toHaveBeenCalled();
  });

  it('accepts typed multiple selections and persists arrays and numbers', async () => {
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({} as never);
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    const result = await service.saveAnswers('event-1', 'participant-a', {
      ...emptyAnswers, interests: ['Technology', 'Reading'], customAnswers: { 'question-number': 42, 'question-multi': ['A', 'C'] },
    }, [
      { id: 'question-number', prompt: 'Number?', type: 'number', required: true, minValue: 1, maxValue: 50 },
      { id: 'question-multi', prompt: 'Select?', type: 'multiple-choice', required: true, options: ['A', 'B', 'C'] },
    ]);
    expect(result.interests).toEqual(['Technology', 'Reading']);
    expect(result.customAnswers).toEqual({ 'question-number': 42, 'question-multi': ['A', 'C'] });
  });

  it('rejects invalid standard options and invalid custom numeric answers', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    await expect(handleQuestionnaire(makeEvent({ method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' }, body: { ...emptyAnswers, interests: ['Astrology'] } }))).rejects.toBeDefined();
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, customAnswers: { 'question-number': '42' } }, [{ id: 'question-number', prompt: 'Number?', type: 'number', required: false }])).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, customAnswers: { 'question-choice': 'Not listed' } }, [{ id: 'question-choice', prompt: 'Choose?', type: 'single-choice', required: false, options: ['A', 'B'] }])).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('allows omitted optional custom answers', async () => {
    vi.spyOn(dynamo, 'send').mockResolvedValueOnce({} as never).mockResolvedValueOnce({} as never);
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    await expect(service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers }, [{ id: 'optional', prompt: 'Optional?', type: 'short-text', required: false }])).resolves.toMatchObject({ customAnswers: {} });
  });

  it('upgrades legacy Vault answers without losing old fields and preserves them on edit', async () => {
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { answers: { giftPreferences: 'Tea', favouriteColours: 'Green', customAnswers: { 'old-id': 'Vintage' }, additionalInformation: 'Keep this' } } } as never);
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    const migrated = await service.getAnswers('event-1', 'participant-a');
    expect(migrated).toMatchObject({ schemaVersion: 2, interests: [], legacyAnswers: { giftPreferences: 'Tea', favouriteColours: 'Green', customAnswers: { 'old-id': 'Vintage' }, additionalInformation: 'Keep this' } });
    send.mockResolvedValueOnce({ Item: { answers: { giftPreferences: 'Tea', favouriteColours: 'Green', customAnswers: { 'old-id': 'Vintage' }, additionalInformation: 'Keep this' } } } as never);
    send.mockResolvedValueOnce({} as never);
    const saved = await service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, interests: ['Reading'] }, []);
    expect(saved.legacyAnswers).toMatchObject({ giftPreferences: 'Tea', customAnswers: { 'old-id': 'Vintage' } });
    const put = send.mock.calls[2]?.[0] as TransactWriteCommand;
    expect(put.input.TransactItems?.[0]).toMatchObject({ Put: { Item: { answers: { schemaVersion: 2, legacyAnswers: { giftPreferences: 'Tea' } } } } });
  });

  it('preserves an old version 2 budget preference in legacy storage without returning it as a current field', async () => {
    const oldAnswers = { ...emptyAnswers, budgetPreference: { min: 500, max: 1000 }, updatedAt: '2025-12-01T00:00:00.000Z' };
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { answers: oldAnswers } } as never);
    const service = new QuestionnaireService(new DynamoQuestionnaireRepository('main', 'vault'));
    const restored = await service.getAnswers('event-1', 'participant-a');
    expect(restored).toMatchObject({ schemaVersion: 2, legacyAnswers: { budgetPreference: { min: 500, max: 1000 } } });
    expect(restored).not.toHaveProperty('budgetPreference');

    send.mockResolvedValueOnce({ Item: { answers: oldAnswers } } as never);
    send.mockResolvedValueOnce({} as never);
    const saved = await service.saveAnswers('event-1', 'participant-a', { ...emptyAnswers, interests: ['Reading'] }, []);
    expect(saved.legacyAnswers?.budgetPreference).toEqual({ min: 500, max: 1000 });
    const transaction = send.mock.calls[2]?.[0] as TransactWriteCommand;
    const putAction = transaction.input.TransactItems?.[0];
    if (!putAction || !('Put' in putAction)) throw new Error('Questionnaire Vault Put is missing.');
    expect(putAction.Put?.Item?.answers).toMatchObject({ legacyAnswers: { budgetPreference: { min: 500, max: 1000 } } });
    expect(putAction.Put?.Item?.answers).not.toHaveProperty('budgetPreference');
  });

  it('rejects personal budget fields in the questionnaire request while retaining event budgets', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    await expect(handleQuestionnaire(makeEvent({
      method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' },
      body: { ...emptyAnswers, budgetPreference: { min: 500, max: 1000 } },
    }))).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('creates and updates required custom-question definitions through the existing API', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { ...eventRecord, customQuestions: [] } } as never);
    send.mockResolvedValueOnce({} as never);
    const created = await handleQuestionnaire(makeEvent({
      method: 'PUT', path: `${questionnaireRoute}/definition`, groups: ['PlatformAdministrator'],
      params: { orgId: 'org-1', eventId: 'event-1', scope: 'definition' },
      body: { questions: [{ prompt: 'Pick a snack', type: 'multiple-choice', options: ['Chocolate', 'Fruit'], required: true }] },
    })) as { questions: Array<{ id: string; prompt: string; required: boolean; type: string; options: string[] }> };
    expect(created.questions).toHaveLength(1);
    expect(created.questions[0]).toMatchObject({ prompt: 'Pick a snack', type: 'multiple-choice', options: ['Chocolate', 'Fruit'], required: true });
    const createCommand = send.mock.calls[1]?.[0] as UpdateCommand;
    expect(createCommand).toBeInstanceOf(UpdateCommand);
    expect(createCommand.input.ExpressionAttributeValues).toMatchObject({ ':questions': created.questions });

    send.mockReset();
    send.mockResolvedValueOnce({ Item: { ...eventRecord, customQuestions: created.questions } } as never);
    send.mockResolvedValueOnce({} as never);
    const updated = await handleQuestionnaire(makeEvent({
      method: 'PUT', path: `${questionnaireRoute}/definition`, groups: ['PlatformAdministrator'],
      params: { orgId: 'org-1', eventId: 'event-1', scope: 'definition' },
      body: { questions: [{ ...created.questions[0], prompt: 'Pick a new snack', required: false }] },
    })) as { questions: Array<{ id: string; prompt: string; required: boolean; type: string; options: string[] }> };
    expect(updated.questions).toEqual([{ ...created.questions[0], prompt: 'Pick a new snack', required: false }]);
    expect((send.mock.calls[1]?.[0] as UpdateCommand).input.ExpressionAttributeValues).toMatchObject({ ':questions': updated.questions });
  });

  it('saves a valid answer to a required custom question through the participant API', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const requiredQuestion = { id: '123e4567-e89b-42d3-a456-426614174000', prompt: 'What snack do you like?', type: 'short-text', required: true };
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { ...eventRecord, customQuestions: [requiredQuestion] } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({} as never);
    const result = await handleQuestionnaire(makeEvent({
      method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' },
      body: { ...emptyAnswers, customAnswers: { [requiredQuestion.id]: 'Chocolate' } },
    })) as { answers: { customAnswers: Record<string, string> } };
    expect(result.answers.customAnswers).toEqual({ [requiredQuestion.id]: 'Chocolate' });
    expect(send.mock.calls[3]?.[0]).toBeInstanceOf(TransactWriteCommand);
  });

  it('does not let an unknown question id satisfy a missing required answer', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const requiredQuestion = { id: '123e4567-e89b-42d3-a456-426614174000', prompt: 'What snack do you like?', type: 'short-text', required: true };
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { ...eventRecord, customQuestions: [requiredQuestion] } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);

    await expect(handleQuestionnaire(makeEvent({
      method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' },
      body: { ...emptyAnswers, customAnswers: { '123e4567-e89b-42d3-a456-426614174001': 'Chocolate' } },
    }))).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate registration when the conditional participant write conflicts', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { eventId: 'event-1', orgId: 'org-1', status: 'active', expiresAt: Math.floor(Date.now() / 1000) + 60 } } as never);
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', name: 'Exchange', status: 'open', participationDeadline: '2099-12-20' } } as never);
    send.mockResolvedValueOnce({ Item: { PK: 'ORG#org-1', SK: 'MEMBER#participant-a' } } as never);
    send.mockResolvedValueOnce({ Item: { name: 'Existing profile name' } } as never);
    send.mockRejectedValueOnce(Object.assign(new Error('Conditional write failed'), { name: 'TransactionCanceledException' }));
    await expect(manageEvents(makeEvent({ method: 'POST', path: '/events/join', body: { inviteCode: 'INVITE' } })))
      .rejects.toMatchObject({ status: 409, code: 'ALREADY_JOINED' });
    const transaction = send.mock.calls[4]?.[0] as TransactWriteCommand;
    expect(transaction.input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Update: expect.objectContaining({ UpdateExpression: expect.stringContaining('participantVersion'), ConditionExpression: '#status = :open' }) }),
      expect.objectContaining({ Put: expect.objectContaining({ ConditionExpression: 'attribute_not_exists(PK)' }) }),
    ]));
  });

  it('replaces a participant’s prior response when editing and derives the Vault key from JWT identity', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-b' } } as never);
    send.mockResolvedValueOnce({ Item: { answers: { ...emptyAnswers, interests: ['Sports'], updatedAt: '2026-01-01T00:00:00.000Z' } } } as never);
    send.mockResolvedValueOnce({} as never);
    await handleQuestionnaire(makeEvent({ method: 'PUT', path: `${questionnaireRoute}/me`, sub: 'participant-b', params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' }, body: {
      ...emptyAnswers, interests: ['Technology'],
    } }));
    const transaction = send.mock.calls[3]?.[0] as TransactWriteCommand;
    const vaultWrite = transaction.input.TransactItems?.find((action) => 'Put' in action);
    expect(vaultWrite && 'Put' in vaultWrite ? vaultWrite.Put?.Item : undefined).toMatchObject({ PK: 'EVENT#event-1', SK: 'PRIVATE#participant-b', userId: 'participant-b', answers: { interests: ['Technology'], schemaVersion: 2 } });
  });

  it('blocks questionnaire access for a user who has not joined the event', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({} as never);
    await expect(handleQuestionnaire(makeEvent({ method: 'GET', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' } })))
      .rejects.toMatchObject({ status: 403 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not let an organizer read participant answers without being that participant', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({} as never);
    await expect(handleQuestionnaire(makeEvent({ method: 'GET', path: `${questionnaireRoute}/me`, sub: 'organizer-a', params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' } })))
      .rejects.toMatchObject({ status: 403 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not allow a participant to submit responses on behalf of another user', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    await expect(handleQuestionnaire(makeEvent({ method: 'PUT', path: `${questionnaireRoute}/me`, params: { orgId: 'org-1', eventId: 'event-1', scope: 'me' }, body: {
      ...emptyAnswers, userId: 'participant-b',
    } }))).rejects.toMatchObject({ status: 400 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('allows organizers to read completion status but never returns response content', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { role: 'organisation-administrator' } } as never);
    send.mockResolvedValueOnce({ Items: [{ userId: 'participant-a', displayName: 'A', joinedAt: '2026-12-01T00:00:00Z', questionnaireStatus: 'SUBMITTED', answers: { giftPreferences: 'secret' } }] } as never);
    const result = await handleParticipants(makeEvent({ method: 'GET', path: '/orgs/org-1/events/event-1/participants', params: { orgId: 'org-1', eventId: 'event-1' }, sub: 'organizer-a' }));
    expect(result).toEqual({ participants: [{ userId: 'participant-a', displayName: 'A', joinedAt: '2026-12-01T00:00:00Z', questionnaireStatus: 'SUBMITTED' }] });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('allows joined participants to see names without completion, identity, or private fields', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { role: 'participant' } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-b' } } as never);
    send.mockResolvedValueOnce({ Items: [{ userId: 'participant-a', displayName: 'A', joinedAt: '2026-12-01T00:00:00Z', email: 'a@example.com', questionnaireStatus: 'SUBMITTED', answers: { giftPreferences: 'secret' } }] } as never);
    const result = await handleParticipants(makeEvent({ method: 'GET', path: '/orgs/org-1/events/event-1/participants', params: { orgId: 'org-1', eventId: 'event-1' }, sub: 'participant-b' }));
    expect(result).toEqual({ participants: [{ displayName: 'A' }] });
    expect(JSON.stringify(result)).not.toMatch(/email|questionnaireStatus|secret|userId|joinedAt/);
  });

  it('denies participant-list access to event non-members', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { role: 'participant' } } as never);
    send.mockResolvedValueOnce({ Item: undefined } as never);
    await expect(handleParticipants(makeEvent({ method: 'GET', path: '/orgs/org-1/events/event-1/participants', params: { orgId: 'org-1', eventId: 'event-1' }, sub: 'outsider' })))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('removes a participant and their Vault response atomically for an organizer', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    process.env.VAULT_TABLE_NAME = 'vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { role: 'organisation-administrator' } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-b' } } as never);
    send.mockResolvedValueOnce({} as never);
    await handleParticipants(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/participants/participant-b', params: { orgId: 'org-1', eventId: 'event-1', userId: 'participant-b' }, sub: 'organizer-a' }));
    const transaction = send.mock.calls[3]?.[0] as TransactWriteCommand;
    expect(transaction.input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Delete: expect.objectContaining({ TableName: 'main', Key: { PK: 'EVENT#event-1', SK: 'PARTICIPANT#participant-b' } }) }),
      expect.objectContaining({ Delete: expect.objectContaining({ TableName: 'vault', Key: { PK: 'EVENT#event-1', SK: 'PRIVATE#participant-b' } }) }),
    ]));
  });

  it('allows participants to update only their own event display name', async () => {
    process.env.MAIN_TABLE_NAME = 'main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: eventRecord } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'participant-a' } } as never);
    send.mockResolvedValueOnce({} as never);
    const result = await handleParticipants(makeEvent({ method: 'PATCH', path: '/orgs/org-1/events/event-1/participants/me', params: { orgId: 'org-1', eventId: 'event-1', userId: 'me' }, body: { displayName: 'A New Name' } }));
    expect(result).toMatchObject({ userId: 'participant-a', displayName: 'A New Name' });
    expect(send.mock.calls[2]?.[0].input).toMatchObject({
      Key: { PK: 'EVENT#event-1', SK: 'PARTICIPANT#participant-a' },
      ExpressionAttributeValues: expect.objectContaining({ ':name': 'A New Name' }),
    });
  });
});
