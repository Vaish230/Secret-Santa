import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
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
const FOURTH = 'party-fourth';
const OUTSIDER = 'party-outsider';
const PARTICIPANTS = [HOST, FRIEND, GUEST, FOURTH];
const NAMES: Record<string, string> = { [HOST]: 'Party Host', [FRIEND]: 'Party Friend', [GUEST]: 'Party Guest', [FOURTH]: 'Party Fourth' };
const HABITS: Record<string, string> = {
  'Party Host': 'does a victory dance after card games',
  'Party Friend': 'does a victory dance after trivia night',
  'Party Guest': 'does a victory dance after mini golf',
  'Party Fourth': 'does a victory dance after puzzle night',
};
const makeEvent = (method: string, path: string, sub = HOST, body?: unknown, params: Record<string, string> = {}): APIGatewayProxyEventV2 => ({
  rawPath: path, pathParameters: params, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method }, authorizer: { jwt: { claims: { sub, name: NAMES[sub] ?? sub, 'cognito:groups': [] } } } },
} as unknown as APIGatewayProxyEventV2);
const requireTestValue = <T,>(value: T | null | undefined): T => {
  if (value === undefined || value === null) throw new Error('Expected test fixture value was missing.');
  return value;
};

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
    await manageEvents(makeEvent('POST', '/events/join', FOURTH, { inviteCode: invite.inviteCode }));
    await handleMatching(makeEvent('POST', `/events/${eventId}/matching/generate`, HOST, {}, { eventId }));
    for (const subject of PARTICIPANTS) {
      await handleFriendshipQuestionnaire(makeEvent('PUT', `/events/${eventId}/friendship-questionnaire/consent`, subject, { consentToBeDescribed: true }, { eventId }));
      const ownView = await handleFriendshipQuestionnaire(makeEvent('GET', `/events/${eventId}/friendship-questionnaire`, subject, undefined, { eventId })) as { targets: Array<{ targetToken: string; displayName: string }> };
      for (const target of ownView.targets) {
        await handleFriendshipQuestionnaire(makeEvent('PUT', `/events/${eventId}/friendship-questionnaire/responses`, subject, {
          targetToken: target.targetToken,
          expectedUpdatedAt: null,
          consentToUseAsClue: true,
          answers: { funnyHabit: HABITS[target.displayName], memorableMoment: 'a trip to Kalsubai', insideJoke: 'calls the kettle the captain', groupAssociation: 'loves board games' },
        }, { eventId }));
      }
    }
  });

  afterAll(async () => {
    if (directory) await rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) Reflect.deleteProperty(process.env, key); else process.env[key] = value;
    }
  });

  const call = (method: 'GET' | 'POST', suffix = '', user = HOST, body?: unknown) => handleRevealParty(makeEvent(
    method, `/events/${eventId}/reveal-party${suffix}`, user, body ?? (method === 'POST' ? {} : undefined), { eventId },
  ));
  const advanceRound = async (milliseconds: number) => {
    const session = await store.send(new GetCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: 'REVEAL_PARTY#SESSION' } })) as { Item?: Record<string, unknown> };
    const roundNumber = Number(session.Item?.currentRoundNumber);
    const sessionId = String(session.Item?.sessionId);
    await store.send(new UpdateCommand({ TableName: LOCAL_MAIN_TABLE, Key: { PK: `EVENT#${eventId}`, SK: `REVEAL_PARTY#ROUND#${sessionId}#${String(roundNumber).padStart(6, '0')}` },
      UpdateExpression: 'SET createdAt = :createdAt', ExpressionAttributeValues: { ':createdAt': new Date(Date.now() - milliseconds).toISOString() } }));
  };

  it('keeps answers private through results, reveals only on the Host action, and restores revealed history', async () => {
    const notStarted = await call('GET') as { state: string; currentRound?: unknown };
    expect(notStarted.state).toBe('not_started');
    await expect(call('POST', '/start', FRIEND)).rejects.toMatchObject({ status: 403 });

    const waiting = await call('POST', '/start') as { state: string };
    expect(waiting.state).toBe('waiting');
    const first = await call('POST', '/rounds/next', HOST, { giftDescription: 'A notebook' }) as { state: string; currentRound: { recipientName: string; clues: string[]; guessOptions?: Array<{ optionId: string; displayName: string }> } };
    expect(first.state).toBe('guessing');
    expect(first.currentRound.recipientName).toBeTruthy();
    expect(first.currentRound.clues).toHaveLength(1);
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
    const actualGiverName = NAMES[String(actualAssignment?.giverUserId)] ?? "";
    const expectedHabitDetail = requireTestValue(HABITS[actualGiverName]).replace(/^does a victory dance after /, '');
    expect(first.currentRound.clues).toHaveLength(1);
    expect(first.currentRound.clues[0]).toContain(expectedHabitDetail);
    const otherGiverDetails = PARTICIPANTS.filter((userId) => userId !== actualAssignment?.giverUserId)
      .map((userId) => requireTestValue(HABITS[requireTestValue(NAMES[userId])]).replace(/^does a victory dance after /, ''));
    expect(otherGiverDetails.every((detail) => !first.currentRound.clues[0]?.includes(detail))).toBe(true);
    const assignment = recipient;
    expect(assignment).toBeTruthy();
    const eligibleGuesser = requireTestValue(PARTICIPANTS.find((userId) => userId !== assignment?.recipientUserId));
    await advanceRound(6_000);
    const eligibleRoom = await call('GET', '', eligibleGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    expect((eligibleRoom as { currentRound?: { clues?: string[] } }).currentRound?.clues?.[0]).toContain(expectedHabitDetail);
    const options = eligibleRoom.currentRound?.guessOptions ?? [];
    const option = options.find((item) => item.displayName === actualGiverName);
    const wrongOption = options.find((item) => item.displayName !== actualGiverName);
    expect(option).toBeTruthy();
    expect(wrongOption).toBeTruthy();
    await call('POST', '/guess', eligibleGuesser, { optionId: wrongOption?.optionId });
    await expect(call('POST', '/guess', eligibleGuesser, { optionId: option?.optionId })).resolves.toEqual({ submitted: true });
    await advanceRound(60_000);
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
    expect(revealed.currentRound.guesses?.some((guess) => guess.correct === true && guess.pointsAwarded === 5)).toBe(true);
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
    await advanceRound(46_000);
    const secondAssignment = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === second.currentRound.recipientName);
    const secondActualAssignment = assignmentRows.Items?.find((item) => item.recipientUserId === secondAssignment?.recipientUserId);
    const secondActualGiverName = NAMES[String(secondActualAssignment?.giverUserId)];
    const secondGuesser = requireTestValue(PARTICIPANTS.find((userId) => userId !== secondAssignment?.recipientUserId));
    const secondRoom = await call('GET', '', secondGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const secondOption = secondRoom.currentRound?.guessOptions?.find((item) => item.displayName === secondActualGiverName);
    await call('POST', '/guess', secondGuesser, { optionId: secondOption?.optionId });
    await advanceRound(60_000);
    await call('POST', '/rounds/close');
    await call('POST', '/rounds/reveal');
    const third = await call('POST', '/rounds/next') as { currentRound: { recipientName: string } };
    await advanceRound(46_000);
    const thirdAssignment = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === third.currentRound.recipientName);
    const thirdActualAssignment = assignmentRows.Items?.find((item) => item.recipientUserId === thirdAssignment?.recipientUserId);
    const thirdActualGiverName = NAMES[String(thirdActualAssignment?.giverUserId)];
    const thirdGuesser = requireTestValue(PARTICIPANTS.find((userId) => userId !== thirdAssignment?.recipientUserId));
    const thirdRoom = await call('GET', '', thirdGuesser) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
    const thirdOption = thirdRoom.currentRound?.guessOptions?.find((item) => item.displayName === thirdActualGiverName);
    await call('POST', '/guess', thirdGuesser, { optionId: thirdOption?.optionId });
    await advanceRound(60_000);
    await call('POST', '/rounds/close');
    await call('POST', '/rounds/reveal');
    const fourth = await call('POST', '/rounds/next') as { currentRound: { roundNumber: number } };
    expect(fourth.currentRound.roundNumber).toBe(4);
    await advanceRound(60_000);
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
    await advanceRound(6_000);
    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    const recipient = assignmentRows.Items?.find((item) => typeof item.recipientUserId === 'string' && NAMES[item.recipientUserId] === round.currentRound.recipientName)?.recipientUserId as string;
    const recipientView = await call('GET', '', recipient) as { currentRound?: { canGuess?: boolean; isRecipient?: boolean; guessOptions?: unknown[] } };
    expect(recipientView.currentRound?.canGuess).toBe(false);
    expect(recipientView.currentRound?.isRecipient).toBe(true);
    expect(recipientView.currentRound).not.toHaveProperty('guessOptions');
    const eligibleUser = requireTestValue(PARTICIPANTS.find((userId) => userId !== recipient));
    const eligibleRoom = await call('GET', '', eligibleUser) as { currentRound?: { guessOptions?: Array<{ optionId: string }> } };
    const optionId = eligibleRoom.currentRound?.guessOptions?.[0]?.optionId;
    await expect(call('POST', '/guess', recipient, { optionId })).rejects.toMatchObject({ status: 403, code: 'RECIPIENT_CANNOT_GUESS' });
    await expect(call('POST', '/rounds/close')).rejects.toMatchObject({ status: 409, code: 'ROUND_STILL_ACTIVE' });
    await advanceRound(60_000);
    await expect(call('POST', '/guess', eligibleUser, { optionId })).rejects.toMatchObject({ status: 409, code: 'GUESSING_CLOSED' });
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

  it('reveals clues and accepts guesses in server-timed stages, then totals exact 5/3/1 scores over four rounds', async () => {
    await call('POST', '/start');
    const initialLeaderboard = await call('GET') as { leaderboard: Array<{ displayName: string; score: number }> };
    expect(initialLeaderboard.leaderboard).toHaveLength(4);
    expect(initialLeaderboard.leaderboard.every((entry) => entry.score === 0)).toBe(true);
    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    const expected = new Map(PARTICIPANTS.map((userId) => [userId, 0]));
    for (let roundNumber = 1; roundNumber <= 4; roundNumber += 1) {
      const started = await call('POST', '/rounds/next') as { currentRound: { recipientName: string; roundNumber: number } };
      expect(started.currentRound.roundNumber).toBe(roundNumber);
      const assignment = assignmentRows.Items?.find((item) => NAMES[String(item.recipientUserId)] === started.currentRound.recipientName);
      const actual = assignmentRows.Items?.find((item) => item.recipientUserId === assignment?.recipientUserId);
      const giverName = NAMES[String(actual?.giverUserId)];
      const eligible = PARTICIPANTS.filter((userId) => userId !== assignment?.recipientUserId);
      const initial = await call('GET', '', eligible[0]) as { currentRound?: { stageNumber?: number; stagePhase?: string; clues?: string[]; canGuess?: boolean; isRecipient?: boolean } };
      expect(initial.currentRound).toMatchObject({ stageNumber: 1, stagePhase: 'clue', clues: [expect.any(String)], canGuess: false, isRecipient: false });
      await expect(call('POST', '/guess', eligible[0], { optionId: 'a'.repeat(64) })).rejects.toMatchObject({ status: 409, code: 'GUESSING_CLOSED' });

      await advanceRound(6_000);
      const submitCorrectAtStage = async (stageTime: number, userId: string, expectedStage: number) => {
        await advanceRound(stageTime);
        const view = await call('GET', '', userId) as { currentRound?: { stageNumber?: number; stagePhase?: string; clues?: string[]; guessOptions?: Array<{ optionId: string; displayName: string }> } };
        expect(view.currentRound?.stageNumber).toBe(expectedStage);
        expect(view.currentRound?.stagePhase).toBe('guess');
      expect(view.currentRound?.clues?.length).toBe(expectedStage);
        const option = view.currentRound?.guessOptions?.find((item) => item.displayName === giverName);
        expect(option).toBeDefined();
        await call('POST', '/guess', userId, { optionId: option?.optionId });
        expected.set(userId, (expected.get(userId) ?? 0) + (expectedStage === 1 ? 5 : expectedStage === 2 ? 3 : 1));
      };
      if (roundNumber === 1) {
        const firstStage = await call('GET', '', eligible[0]) as { currentRound?: { guessOptions?: Array<{ optionId: string; displayName: string }> } };
        const wrong = firstStage.currentRound?.guessOptions?.find((item) => item.displayName !== giverName);
        expect(wrong).toBeDefined();
        await call('POST', '/guess', eligible[0], { optionId: wrong?.optionId });
        await submitCorrectAtStage(26_000, requireTestValue(eligible[0]), 2);
        const afterCorrect = await call('GET', '', eligible[0]) as { currentRound?: { canGuess?: boolean; guessOptions?: unknown[] } };
        expect(afterCorrect.currentRound?.canGuess).toBe(false);
        expect(afterCorrect.currentRound).not.toHaveProperty('guessOptions');
        await expect(call('POST', '/guess', eligible[0], { optionId: 'a'.repeat(64) })).rejects.toMatchObject({ status: 409, code: 'GUESS_ALREADY_CORRECT' });
      } else await submitCorrectAtStage(6_000, requireTestValue(eligible[0]), 1);
      await submitCorrectAtStage(26_000, requireTestValue(eligible[1]), 2);
      await submitCorrectAtStage(46_000, requireTestValue(eligible[2]), 3);
      await advanceRound(60_000);
      await call('POST', '/rounds/close');
      const revealed = await call('POST', '/rounds/reveal') as { currentRound?: { guesses?: Array<{ pointsAwarded?: number }> } };
      expect(revealed.currentRound?.guesses?.map((guess) => guess.pointsAwarded).sort((a, b) => Number(a) - Number(b)))
        .toEqual(roundNumber === 1 ? [1, 3, 3] : [1, 3, 5]);
    }
    const completed = await call('POST', '/complete') as { state: string; leaderboard: Array<{ displayName: string; score: number }> };
    expect(completed.state).toBe('completed');
    expect(Object.fromEntries(completed.leaderboard.map((entry) => [entry.displayName, entry.score]))).toEqual(
      Object.fromEntries(PARTICIPANTS.map((userId) => [NAMES[userId], expected.get(userId)])),
    );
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
    await advanceRound(6_000);
    const assignmentRows = await store.send(new QueryCommand({
      TableName: LOCAL_VAULT_TABLE, KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'ASSIGNMENT#' },
    })) as { Items?: Array<Record<string, unknown>> };
    // The Host cannot guess their own gift; complete that round and proceed until eligible.
    for (let attempts = 0; round.currentRound.recipientName === NAMES[HOST] && attempts < PARTICIPANTS.length; attempts += 1) {
      await advanceRound(60_000);
      await call('POST', '/rounds/close');
      await call('POST', '/rounds/reveal');
      round = await call('POST', '/rounds/next') as typeof round;
      await advanceRound(6_000);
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
    await advanceRound(60_000);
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
    await expect(call('POST', '/rounds/close')).rejects.toMatchObject({ status: 409, code: 'ROUND_STILL_ACTIVE' });
    await advanceRound(60_000);
    await call('POST', '/rounds/close');
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    await call('POST', '/rounds/reveal');
    await expect(call('POST', '/complete')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
    const next = await call('POST', '/rounds/next') as { currentRound?: { roundNumber: number } };
    expect(next.currentRound?.roundNumber).toBe(2);
    await expect(call('POST', '/rounds/next')).rejects.toMatchObject({ status: 409, code: 'INVALID_PARTY_TRANSITION' });
  });
});
