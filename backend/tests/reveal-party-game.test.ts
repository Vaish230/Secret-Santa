import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const envBefore = Object.fromEntries(['STAGE', 'LOCAL_TEST_MODE', 'NODE_ENV', 'MAIN_TABLE_NAME', 'VAULT_TABLE_NAME', 'CHAT_TABLE_NAME', 'LOCAL_DATA_FILE'].map((key) => [key, process.env[key]]));
process.env.STAGE = 'local'; process.env.LOCAL_TEST_MODE = '1'; process.env.NODE_ENV = 'test';
const [{ LocalDocumentStore, LOCAL_MAIN_TABLE, LOCAL_VAULT_TABLE, LOCAL_CHAT_TABLE }, { setDynamoClientForTests }, { manageEvents }, { handleMatching }, { handleRevealParty }, { handleFriendshipQuestionnaire }] = await Promise.all([
  import('../src/shared/local-document-store'), import('../src/shared/dynamo'),
  import('../src/modules/events/manage.handler'), import('../src/modules/events/matching.handler'), import('../src/modules/events/reveal-party.handler'), import('../src/modules/events/friendship-questionnaire.handler'),
]);

const HOST = 'party-host';
const FRIEND = 'party-friend';
const GUEST = 'party-guest';
const OUTSIDER = 'party-outsider';
const PARTICIPANTS = [HOST, FRIEND, GUEST];
const NAMES: Record<string, string> = { [HOST]: 'Party Host', [FRIEND]: 'Party Friend', [GUEST]: 'Party Guest' };
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path, pathParameters: params, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, name: NAMES[sub] ?? sub, 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);

describe('Reveal Party shared guessing game', () => {
  let directory = '';
  let store: InstanceType<typeof LocalDocumentStore>;
  let eventId = '';

  beforeEach(async () => {
    if (!directory) directory = await mkdtemp(join(tmpdir(), 'sss-reveal-game-'));
    const dataPath = join(directory, 'data.json');
    process.env.LOCAL_DATA_FILE = dataPath;
    process.env.MAIN_TABLE_NAME = LOCAL_MAIN_TABLE;
    process.env.VAULT_TABLE_NAME = LOCAL_VAULT_TABLE;
    process.env.CHAT_TABLE_NAME = LOCAL_CHAT_TABLE;
    store = new LocalDocumentStore(dataPath);
    await store.reset();
    setDynamoClientForTests(store);
    const created = await manageEvents(makeEvent('POST', '/events', HOST, {
      name: 'Reveal game test', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 50,
    })) as { id: string };
    eventId = created.id;
    const invite = await manageEvents(makeEvent('POST', `/events/${eventId}/invite`, HOST, {}, { eventId })) as { inviteCode: string };
    await manageEvents(makeEvent('POST', '/events/join', FRIEND, { inviteCode: invite.inviteCode }));
    await manageEvents(makeEvent('POST', '/events/join', GUEST, { inviteCode: invite.inviteCode }));
    await handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
    for (const subject of PARTICIPANTS) {
      await handleFriendshipQuestionnaire(makeEvent('PUT', `/events/${eventId}/friendship-questionnaire/consent`, subject, { consentToBeDescribed: true }, { eventId }));
      const ownView = await handleFriendshipQuestionnaire(makeEvent('GET', `/events/${eventId}/friendship-questionnaire`, subject, undefined, { eventId })) as { targets: Array<{ targetToken: string; displayName: string }> };
      for (const target of ownView.targets) {
        await handleFriendshipQuestionnaire(makeEvent('PUT', `/events/${eventId}/friendship-questionnaire/responses`, subject, {
          targetToken: target.targetToken,
          expectedUpdatedAt: null,
          consentToUseAsClue: true,
          answers: { funnyHabit: 'does a small victory dance after a board game', memorableMoment: '', insideJoke: '', groupAssociation: '' },
        }, { eventId }));
      }
    }
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  const call = (method: 'GET' | 'POST', suffix = '', user = HOST, body?: unknown) => handleRevealParty(makeEvent(
    method, `/events/${eventId}/reveal-party${suffix}`, user, body ?? (method === 'POST' ? {} : undefined), { eventId },
  ));

  it('keeps answers private through results, reveals only on the Host action, and restores revealed history', async () => {
    const notStarted = await call('GET') as { state: string; currentRound?: unknown };
    expect(notStarted.state).toBe('not_started');
    await expect(call('POST', '/start', FRIEND)).rejects.toMatchObject({ status: 403 });

    const waiting = await call('POST', '/start') as { state: string };
    expect(waiting.state).toBe('waiting');
    const first = await call('POST', '/rounds/next', HOST, { giftDescription: 'A notebook' }) as { state: string; currentRound: { recipientName: string; clues: string[]; guessOptions?: Array<{ optionId: string; displayName: string }> } };
    expect(first.state).toBe('guessing');
    expect(first.currentRound.recipientName).toBeTruthy();
    expect(first.currentRound.clues).toEqual(['Friends have noticed a harmless, funny habit: does a small victory dance after a board game.']);
    expect(JSON.stringify(first)).not.toMatch(/party-host|party-friend|party-guest|giverUserId|recipientUserId|answerGiver/i);

    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    const currentRoundRows = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'REVEAL_PARTY#ROUND#' },
    })) as { Items?: Array<Record<string, unknown>> };
    const recipientName = first.currentRound.recipientName;
    const recipient = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === recipientName);
    const actualAssignment = assignmentRows.Items?.find((item) => item.recipientUserId === recipient?.recipientUserId);
    const actualGiverName = NAMES[String(actualAssignment?.giverUserId)];
    const assignment = recipient;
    expect(assignment).toBeTruthy();
    const eligibleGuesser = PARTICIPANTS.find((userId) => userId !== assignment?.recipientUserId)!;
    const eligibleRoom = await call('GET', '', eligibleGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const options = eligibleRoom.currentRound?.guessOptions ?? [];
    const option = options.find((item) => item.displayName === actualGiverName);
    const wrongOption = options.find((item) => item.displayName !== actualGiverName);
    expect(option).toBeTruthy();
    expect(wrongOption).toBeTruthy();
    await call('POST', '/guess', eligibleGuesser, { optionId: wrongOption?.optionId });
    await expect(call('POST', '/guess', eligibleGuesser, { optionId: option?.optionId })).resolves.toEqual({ submitted: true });
    await expect(call('POST', '/rounds/close', FRIEND)).rejects.toMatchObject({ status: 403 });
    const results = await call('POST', '/rounds/close') as { state: string; currentRound: Record<string, unknown> };
    expect(results.state).toBe('results');
    expect(results.currentRound).not.toHaveProperty('giverName');
    expect(results.currentRound.guesses).toBeDefined();
    expect(results.currentRound.guesses).toHaveLength(1);
    expect(JSON.stringify(results.currentRound)).not.toMatch(/correct|pointsAwarded|giverName|party-host|party-friend|party-guest/i);

    const revealed = await call('POST', '/rounds/reveal') as { state: string; currentRound: { giverName?: string; guesses?: Array<{ correct?: boolean; pointsAwarded?: number }> }; leaderboard: Array<{ score: number }> };
    expect(revealed.state).toBe('giver_revealed');
    expect(revealed.currentRound.giverName).toBe(actualGiverName);
    expect(revealed.currentRound.giverName).toBeTruthy();
    expect(revealed.currentRound.guesses?.some((guess) => guess.correct === true && guess.pointsAwarded === 1)).toBe(true);
    const refreshed = await call('GET', '', FRIEND) as typeof revealed;
    expect(refreshed.currentRound.giverName).toBe(revealed.currentRound.giverName);
    expect(refreshed.currentRound.guesses).toEqual(revealed.currentRound.guesses);
    expect(refreshed.leaderboard).toEqual(revealed.leaderboard);

    // A repeated reveal request is idempotent and cannot award the same point twice.
    const repeated = await call('POST', '/rounds/reveal') as typeof revealed;
    expect(repeated.leaderboard).toEqual(revealed.leaderboard);
    expect(currentRoundRows.Items).toHaveLength(1);
    const party = (await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'REVEAL_PARTY#SESSION' } }))) as { Item?: Record<string, unknown> };
    const firstRoundScores = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': `REVEAL_PARTY#SCORE#${String(party.Item?.sessionId)}#000001#` },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(firstRoundScores.Items).toHaveLength(1);

    const second = await call('POST', '/rounds/next') as { currentRound: { recipientName: string; guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const secondAssignment = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === second.currentRound.recipientName);
    const secondActualAssignment = assignmentRows.Items?.find((item) => item.recipientUserId === secondAssignment?.recipientUserId);
    const secondActualGiverName = NAMES[String(secondActualAssignment?.giverUserId)];
    const secondGuesser = PARTICIPANTS.find((userId) => userId !== secondAssignment?.recipientUserId)!;
    const secondRoom = await call('GET', '', secondGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const secondOption = secondRoom.currentRound?.guessOptions?.find((item) => item.displayName === secondActualGiverName);
    await call('POST', '/guess', secondGuesser, { optionId: secondOption?.optionId });
    await call('POST', '/rounds/close');
    await call('POST', '/rounds/reveal');
    const third = await call('POST', '/rounds/next') as { currentRound: { recipientName: string } };
    const thirdAssignment = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === third.currentRound.recipientName);
    const thirdActualAssignment = assignmentRows.Items?.find((item) => item.recipientUserId === thirdAssignment?.recipientUserId);
    const thirdActualGiverName = NAMES[String(thirdActualAssignment?.giverUserId)];
    const thirdGuesser = PARTICIPANTS.find((userId) => userId !== thirdAssignment?.recipientUserId)!;
    const thirdRoom = await call('GET', '', thirdGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const thirdOption = thirdRoom.currentRound?.guessOptions?.find((item) => item.displayName === thirdActualGiverName);
    await call('POST', '/guess', thirdGuesser, { optionId: thirdOption?.optionId });
    await call('POST', '/rounds/close');
    await call('POST', '/rounds/reveal');
    const completed = await call('POST', '/complete') as { state: string; currentRound: { giverName?: string } };
    expect(completed.state).toBe('completed');
    expect(completed.currentRound.giverName).toBeTruthy();
    const event = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND SK = :sk',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':sk': 'META' },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(event.Items?.[0]).toMatchObject({ status: 'completed', revealState: 'completed' });
    await expect(call('POST', '/start')).rejects.toMatchObject({ status: 409, code: 'PARTY_EVENT_CLOSED' });
    await expect(call('POST', '/rounds/next')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await expect(call('POST', '/rounds/close')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await expect(call('POST', '/rounds/reveal')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await expect(call('POST', '/guess', HOST, { optionId: 'a'.repeat(64) })).rejects.toMatchObject({ status: 409, code: 'GUESSING_CLOSED' });
    await expect(call('POST', '/complete')).resolves.toMatchObject({ state: 'completed' });
  });

  it('rejects guesses from the recipient and after the guessing round closes', async () => {
    await call('POST', '/start');
    const round = await call('POST', '/rounds/next') as { currentRound: { recipientName: string; guessOptions?: Array<{ optionId: string }> } };
    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    const recipient = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === round.currentRound.recipientName)?.recipientUserId as string;
    const recipientView = await call('GET', '', recipient) as { currentRound?: { canGuess?: boolean; guessOptions?: unknown[] } };
    expect(recipientView.currentRound?.canGuess).toBe(false);
    expect(recipientView.currentRound).not.toHaveProperty('guessOptions');
    const eligibleUser = PARTICIPANTS.find((userId) => userId !== recipient)!;
    const eligibleRoom = await call('GET', '', eligibleUser) as { currentRound?: { guessOptions?: Array<{ optionId: string }> } };
    const optionId = eligibleRoom.currentRound?.guessOptions?.[0]?.optionId;
    await expect(call('POST', '/guess', recipient, { optionId })).rejects.toMatchObject({ status: 403, code: 'RECIPIENT_CANNOT_GUESS' });
    await call('POST', '/rounds/close');
    await expect(call('POST', '/guess', eligibleUser, { optionId })).rejects.toMatchObject({ status: 409, code: 'GUESSING_CLOSED' });
  });

  it('serializes simultaneous Host next-round requests and rejects a premature party end', async () => {
    await call('POST', '/start');
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    const attempts = await Promise.allSettled([call('POST', '/rounds/next'), call('POST', '/rounds/next')]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    const room = await call('GET') as { state: string; currentRound?: { roundNumber: number } };
    expect(room.state).toBe('guessing');
    expect(room.currentRound?.roundNumber).toBe(1);
    const rounds = await store.send(new QueryCommand({
      TableName: LOCAL_MAIN_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'REVEAL_PARTY#ROUND#' },
    })) as { Items?: Array<Record<string, unknown>> };
    expect(rounds.Items).toHaveLength(1);
  });

  it('denies an authenticated outsider every room and mutation endpoint', async () => {
    await expect(call('GET', '', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/start', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await call('POST', '/start');
    await call('POST', '/rounds/next');
    const roomBefore = await call('GET', '', HOST) as { state: string; currentRound?: { roundNumber: number } };
    expect(roomBefore.state).toBe('guessing');
    await expect(call('GET', '', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/guess', OUTSIDER, { optionId: 'a'.repeat(64) })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/rounds/next', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/rounds/close', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/rounds/reveal', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/complete', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(call('POST', '/start', OUTSIDER)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    const roomAfter = await call('GET', '', HOST) as typeof roomBefore;
    expect(roomAfter).toMatchObject({ state: 'guessing', currentRound: { roundNumber: 1 } });
  });

  it('lets the Host guess and update a guess through the participant path without seeing the answer early', async () => {
    await call('POST', '/start');
    let round = await call('POST', '/rounds/next') as { currentRound: { recipientName: string } };
    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    // The Host cannot guess their own gift; complete that round and proceed until eligible.
    for (let attempts = 0; round.currentRound.recipientName === NAMES[HOST] && attempts < PARTICIPANTS.length; attempts += 1) {
      await call('POST', '/rounds/close');
      await call('POST', '/rounds/reveal');
      round = await call('POST', '/rounds/next') as typeof round;
    }
    expect(round.currentRound.recipientName).not.toBe(NAMES[HOST]);
    const recipient = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === round.currentRound.recipientName);
    const actual = assignmentRows.Items?.find((item) => item.recipientUserId === recipient?.recipientUserId);
    const actualGiverName = NAMES[String(actual?.giverUserId)];
    const hostView = await call('GET', '', HOST) as { state: string; currentRound?: { canGuess?: boolean; guessOptions?: Array<{ optionId: string; displayName: string }>; myGuessOptionId?: string; giverName?: string; guesses?: unknown[] } };
    expect(hostView.currentRound?.canGuess).toBe(true);
    expect(hostView.currentRound).not.toHaveProperty('giverName');
    expect(hostView.currentRound).not.toHaveProperty('guesses');
    const options = hostView.currentRound?.guessOptions ?? [];
    const correct = options.find((option) => option.displayName === actualGiverName);
    const incorrect = options.find((option) => option.displayName !== actualGiverName);
    expect(correct).toBeTruthy();
    expect(incorrect).toBeTruthy();
    await expect(call('POST', '/guess', HOST, { optionId: incorrect?.optionId })).resolves.toEqual({ submitted: true });
    await expect(call('POST', '/guess', HOST, { optionId: correct?.optionId })).resolves.toEqual({ submitted: true });
    const updatedHostView = await call('GET', '', HOST) as typeof hostView;
    expect(updatedHostView.currentRound?.myGuessOptionId).toBe(correct?.optionId);
    expect(updatedHostView.currentRound).not.toHaveProperty('giverName');
    await call('POST', '/rounds/close');
    const closedHostView = await call('GET', '', HOST) as { currentRound?: { giverName?: string; guesses?: Array<Record<string, unknown>> } };
    expect(closedHostView.currentRound).not.toHaveProperty('giverName');
    expect(closedHostView.currentRound?.guesses).toHaveLength(1);
    expect(closedHostView.currentRound?.guesses?.[0]).not.toHaveProperty('correct');
    expect(closedHostView.currentRound?.guesses?.[0]).not.toHaveProperty('pointsAwarded');
    await call('POST', '/rounds/reveal');
    const revealedHostView = await call('GET', '', HOST) as { currentRound?: { giverName?: string; guesses?: Array<Record<string, unknown>> } };
    expect(revealedHostView.currentRound?.giverName).toBe(actualGiverName);
    expect(revealedHostView.currentRound?.guesses?.[0]).toHaveProperty('correct', true);
  });

  it('rejects skipped rounds, duplicate round creation, and completion while any rounds remain unrevealed', async () => {
    await call('POST', '/start');
    await expect(call('POST', '/rounds/next', HOST, { roundNumber: 3 })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await call('POST', '/rounds/next');
    await expect(call('POST', '/rounds/next')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await call('POST', '/rounds/close');
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await call('POST', '/rounds/reveal');
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    const next = await call('POST', '/rounds/next') as { currentRound?: { roundNumber: number } };
    expect(next.currentRound?.roundNumber).toBe(2);
    await expect(call('POST', '/rounds/next')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
  });
});
