import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { RevealPartyGuessResult, RevealPartyRoomView, RevealPartyRoundView, RevealPartyState } from '@sss/shared';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { dynamo } from '../../shared/dynamo';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventParticipant, vaultTable } from './event-access';
import { DynamoParticipantRepository } from './participant.repository';
import { resolveParticipantDisplayName, usableDisplayName } from './display-name';
import { generateFriendshipClues } from './friendship-clues';

const SESSION_SK = 'REVEAL_PARTY#SESSION';
const roundKey = (sessionId: string, round: number) => `REVEAL_PARTY#ROUND#${sessionId}#${String(round).padStart(6, '0')}`;
const guessPrefix = (sessionId: string, round: number) => `REVEAL_PARTY#GUESS#${sessionId}#${String(round).padStart(6, '0')}#`;
const resultKey = (sessionId: string, round: number) => `REVEAL_PARTY#RESULT#${sessionId}#${String(round).padStart(6, '0')}`;
const scorePrefix = (sessionId: string) => `REVEAL_PARTY#SCORE#${sessionId}#`;
const STAGE_MS = 20_000;
const CLUE_PHASE_MS = 5_000;
const stageForRound = (round: RoundRecord, now = Date.now()) => {
  if (round.stageVersion !== 1) return {
    stageNumber: 3,
    stagePhase: round.state === 'guessing' ? 'guess' as const : 'ended' as const,
    secondsRemaining: 0,
  };
  const startedAt = typeof round.createdAt === 'string' ? Date.parse(round.createdAt) : NaN;
  const elapsed = Number.isFinite(startedAt) ? Math.max(0, now - startedAt) : 0;
  const stageNumber = Math.min(3, Math.floor(elapsed / STAGE_MS) + 1);
  const withinStage = elapsed - ((stageNumber - 1) * STAGE_MS);
  const stagePhase = elapsed >= 3 * STAGE_MS ? 'ended' as const : withinStage < CLUE_PHASE_MS ? 'clue' as const : 'guess' as const;
  const phaseRemaining = stagePhase === 'clue' ? CLUE_PHASE_MS - withinStage : STAGE_MS - withinStage;
  return { stageNumber, stagePhase, secondsRemaining: Math.max(0, Math.ceil(phaseRemaining / 1000)) };
};
const pointsForStage = (stage: number) => stage === 1 ? 5 : stage === 2 ? 3 : 1;

const roundInput = z.object({
  giftDescription: z.string().trim().max(500).optional(),
}).strict();
const guessInput = z.object({ optionId: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const emptyInput = z.object({}).strict();

type PartyRecord = Record<string, unknown> & {
  state: RevealPartyState;
  sessionId: string;
  drawId: string;
  hostUserId: string;
  recipientOrder: string[];
  currentRoundNumber: number;
  totalRounds: number;
  scores: Record<string, number>;
};
type RoundRecord = Record<string, unknown> & { sessionId: string; roundNumber: number; recipientUserId: string; state: string };

const recordAt = async (tableName: string, eventId: string, sk: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: tableName, Key: { PK: `EVENT#${eventId}`, SK: sk }, ConsistentRead: true }));
  return result.Item as Record<string, unknown> | undefined;
};
const partyAt = async (eventId: string): Promise<PartyRecord | undefined> => {
  const item = await recordAt(mainTable(), eventId, SESSION_SK);
  return item && typeof item.state === 'string' && typeof item.sessionId === 'string' && typeof item.drawId === 'string'
    && Array.isArray(item.recipientOrder) && typeof item.currentRoundNumber === 'number' && typeof item.totalRounds === 'number'
    ? item as PartyRecord : undefined;
};
const getRound = async (eventId: string, sessionId: string, round: number): Promise<RoundRecord | undefined> => {
  const item = await recordAt(mainTable(), eventId, roundKey(sessionId, round));
  return item && typeof item.recipientUserId === 'string' && typeof item.state === 'string'
    ? item as RoundRecord : undefined;
};
const queryPrefix = async (tableName: string, eventId: string, prefix: string) => {
  const rows: Array<Record<string, unknown>> = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': prefix },
      ConsistentRead: true,
      ...(startKey ? { ExclusiveStartKey: startKey } : {}),
    }));
    rows.push(...(result.Items ?? []));
    startKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (startKey);
  return rows;
};

const getParticipantNames = async (eventId: string, userIds: string[]) => {
  const repository = new DynamoParticipantRepository(mainTable());
  const unique = [...new Set(userIds)];
  const participants = await Promise.all(unique.map(async (userId) => ({ userId, record: await repository.get(eventId, userId) })));
  const profiles = await repository.getProfileNames(participants.filter((item) => !usableDisplayName(item.record?.displayName)).map((item) => item.userId));
  const names = new Map<string, string>();
  for (const item of participants) {
    const name = resolveParticipantDisplayName(item.record?.displayName, profiles.get(item.userId));
    if (!usableDisplayName(name)) throw new AppError(409, 'PARTY_NAME_UNAVAILABLE', 'A joined participant needs a usable display name before the party can continue.');
    names.set(item.userId, name);
  }
  return names;
};

const optionIdFor = (sessionId: string, userId: string) => createHash('sha256').update(`${sessionId}\u0000${userId}`).digest('hex');
const isHost = (record: Record<string, unknown>, userId: string) => record.ownerUserId === userId;
const requireHost = (record: Record<string, unknown>, userId: string) => {
  if (!isHost(record, userId)) throw new AppError(403, 'FORBIDDEN', 'Only the event Host can manage Reveal Party rounds.');
};

const assignmentRoster = async (eventId: string, drawId: string) => {
  const rows = await queryPrefix(vaultTable(), eventId, `ASSIGNMENT#${drawId}#`);
  const assignments = rows.filter((row) => row.drawId === drawId && typeof row.giverUserId === 'string' && typeof row.recipientUserId === 'string')
    .map((row) => ({ giver: String(row.giverUserId), recipient: String(row.recipientUserId) }));
  const givers = new Set(assignments.map((item) => item.giver));
  const recipients = new Set(assignments.map((item) => item.recipient));
  if (assignments.length < 2 || givers.size !== assignments.length || recipients.size !== assignments.length
    || assignments.some((item) => item.giver === item.recipient) || [...givers].some((userId) => !recipients.has(userId))) {
    throw new AppError(409, 'PARTY_DRAW_INVALID', 'This active draw is not a complete one-to-one participant roster.');
  }
  const participantRows = await new DynamoParticipantRepository(mainTable()).list(eventId);
  const participantIds = new Set(participantRows.flatMap((row) => typeof row.userId === 'string' ? [row.userId] : []));
  if (participantIds.size !== givers.size || [...givers].some((userId) => !participantIds.has(userId))) {
    throw new AppError(409, 'PARTY_DRAW_INVALID', 'Every joined participant must have an active assignment before Reveal Party starts.');
  }
  return { assignments, participantIds: [...givers] };
};

const shuffled = <T,>(values: T[]): T[] => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
};

const assignmentAnswer = async (eventId: string, drawId: string, recipientUserId: string) => {
  const rows = await queryPrefix(vaultTable(), eventId, `ASSIGNMENT#${drawId}#`);
  const matches = rows.filter((row) => row.drawId === drawId && row.recipientUserId === recipientUserId && typeof row.giverUserId === 'string');
  if (matches.length !== 1) throw new AppError(409, 'PARTY_ANSWER_UNAVAILABLE', 'The current round answer could not be verified from the active draw.');
  return String(matches[0]!.giverUserId);
};

const automaticCluesForGiver = async (eventId: string, giverUserId: string) => {
  const consent = await recordAt(vaultTable(), eventId, `FRIENDSHIP#CONSENT#${giverUserId}`);
  if (consent?.consentToBeDescribed !== true) return [];
  const [participantRows, responseRows] = await Promise.all([
    new DynamoParticipantRepository(mainTable()).list(eventId),
    queryPrefix(vaultTable(), eventId, `FRIENDSHIP#TARGET#${giverUserId}#`),
  ]);
  const participantIds = participantRows.flatMap((row) => typeof row.userId === 'string' ? [row.userId] : []);
  const activeParticipants = new Set(participantIds);
  const names = await getParticipantNames(eventId, participantIds);
  const observations = responseRows.flatMap((row) => {
    if (row.targetUserId !== giverUserId || typeof row.sourceUserId !== 'string' || !activeParticipants.has(row.sourceUserId)
      || !row.answers || typeof row.answers !== 'object') return [];
    return [{ sourceUserId: row.sourceUserId, answers: row.answers as import('@sss/shared').FriendshipObservationAnswers, consentToUseAsClue: row.consentToUseAsClue === true }];
  });
  return generateFriendshipClues({
    subjectUserId: giverUserId,
    consentToBeDescribed: true,
    observations,
    participantNames: [...names.values()],
    participantIds,
  });
};

const queryRoundGuesses = async (eventId: string, sessionId: string, roundNumber: number) => queryPrefix(mainTable(), eventId, guessPrefix(sessionId, roundNumber));

const publicRound = async (
  eventId: string,
  party: PartyRecord,
  round: RoundRecord,
  viewerId: string,
  allParticipantIds: string[],
  state: RevealPartyState,
): Promise<RevealPartyRoundView> => {
  const recipientUserId = String(round.recipientUserId);
  const recipientName = (await getParticipantNames(eventId, [recipientUserId])).get(recipientUserId)!;
  const allGuesses = await queryRoundGuesses(eventId, party.sessionId, Number(round.roundNumber));
  const timeline = stageForRound(round as RoundRecord);
  const guesses = allGuesses.filter((guess) => Number(guess.stageNumber ?? (round.stageVersion === 1 ? 1 : 3)) === timeline.stageNumber);
  const countableGuesses = state === 'guessing'
    ? allGuesses.filter((guess) => Number(guess.stageNumber ?? (round.stageVersion === 1 ? 1 : 3)) <= timeline.stageNumber)
    : allGuesses;
  const guessCount = new Set(countableGuesses.flatMap((guess) => typeof guess.guesserUserId === 'string' ? [guess.guesserUserId] : [])).size;
  const safe: RevealPartyRoundView = {
    roundNumber: Number(round.roundNumber),
    totalRounds: party.totalRounds,
    recipientName,
    ...(typeof round.giftDescription === 'string' && round.giftDescription ? { giftDescription: round.giftDescription } : {}),
    clues: Array.isArray(round.clues) ? round.clues.filter((item): item is string => typeof item === 'string').slice(0, timeline.stageNumber) : [],
    ...timeline,
    guessCount,
    eligibleGuessCount: Math.max(0, allParticipantIds.length - 1),
    everyoneSubmitted: guessCount >= Math.max(0, allParticipantIds.length - 1),
    isRecipient: viewerId === recipientUserId,
  };
  const ownGuess = [...guesses].reverse().find((guess) => guess.guesserUserId === viewerId);
  if (typeof ownGuess?.optionId === 'string') safe.myGuessOptionId = ownGuess.optionId;
  if (state === 'guessing') {
    safe.canGuess = viewerId !== recipientUserId && timeline.stagePhase === 'guess' && !allGuesses.some((guess) => guess.guesserUserId === viewerId && guess.correct === true);
    if (safe.canGuess) {
      const ids = allParticipantIds.filter((userId) => userId !== recipientUserId);
      const names = await getParticipantNames(eventId, ids);
      safe.guessOptions = ids.map((userId) => ({ optionId: optionIdFor(party.sessionId, userId), displayName: names.get(userId)! }));
    }
  }
  if (state === 'results' || state === 'revealing') {
    const result = await recordAt(vaultTable(), eventId, resultKey(party.sessionId, Number(round.roundNumber)));
    const resultGuesses = Array.isArray(result?.guesses) ? result.guesses as Array<{ guesserUserId?: unknown; guessedUserId?: unknown }> : [];
    const guesserIds = resultGuesses.flatMap((guess) => typeof guess.guesserUserId === 'string' ? [guess.guesserUserId] : []);
    const guessedIds = resultGuesses.flatMap((guess) => typeof guess.guessedUserId === 'string' ? [guess.guessedUserId] : []);
    const names = await getParticipantNames(eventId, [...guesserIds, ...guessedIds]);
    safe.guesses = resultGuesses.flatMap((guess) => {
      if (typeof guess.guesserUserId !== 'string' || typeof guess.guessedUserId !== 'string') return [];
      return [{ guesserName: names.get(guess.guesserUserId)!, guessedName: names.get(guess.guessedUserId)! }];
    });
  }
  if (state === 'giver_revealed' || state === 'completed') {
    if (typeof round.giverDisplayName === 'string') safe.giverName = round.giverDisplayName;
    if (Array.isArray(round.publicResults)) safe.guesses = round.publicResults as RevealPartyGuessResult[];
  }
  return safe;
};

const buildRoom = async (eventId: string, party: PartyRecord | undefined, record: Record<string, unknown>, viewerId: string): Promise<RevealPartyRoomView> => {
  if (!party || party.drawId !== record.activeDrawId) return {
    eventId, state: 'not_started', isHost: isHost(record, viewerId), participantCount: 0, revealedRounds: [], leaderboard: [],
  };
  const participants = party.recipientOrder;
  const names = await getParticipantNames(eventId, participants);
  const roundRows = await queryPrefix(mainTable(), eventId, `REVEAL_PARTY#ROUND#${party.sessionId}#`);
  const byRound = new Map(roundRows.flatMap((round) => typeof round.roundNumber === 'number' ? [[round.roundNumber, round as RoundRecord] as const] : []));
  const revealedRounds: RevealPartyRoundView[] = [];
  for (const [roundNo, round] of [...byRound].sort(([a], [b]) => a - b)) {
    if (round.state === 'giver_revealed') revealedRounds.push(await publicRound(eventId, party, round, viewerId, participants, 'giver_revealed'));
    void roundNo;
  }
  const currentRound = party.currentRoundNumber > 0 ? byRound.get(party.currentRoundNumber) : undefined;
  const currentRoundView = currentRound
    ? await publicRound(eventId, party, currentRound, viewerId, participants, party.state)
    : undefined;
  const allRevealedRoundNumbers = new Set(revealedRounds.map((round) => round.roundNumber));
  const scoreRows = await queryPrefix(mainTable(), eventId, scorePrefix(party.sessionId));
  const totals = new Map<string, number>(participants.map((userId): [string, number] => [userId, 0]));
  for (const row of scoreRows) {
    if (typeof row.userId !== 'string' || typeof row.roundNumber !== 'number' || !allRevealedRoundNumbers.has(row.roundNumber)) continue;
    totals.set(row.userId, (totals.get(row.userId) ?? 0) + (typeof row.points === 'number' ? row.points : 1));
  }
  const leaderboard = [...totals].map(([userId, score]) => ({ displayName: names.get(userId) ?? 'Participant', score }))
    .sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName));
  return {
    eventId, state: party.state, isHost: isHost(record, viewerId), participantCount: participants.length,
    ...(currentRoundView ? { currentRound: currentRoundView } : {}), revealedRounds, leaderboard,
  };
};

const room = async (eventId: string, record: Record<string, unknown>, viewerId: string) => buildRoom(eventId, await partyAt(eventId), record, viewerId);

const startParty = async (eventId: string, record: Record<string, unknown>, viewerId: string) => {
  requireHost(record, viewerId);
  const drawId = typeof record.activeDrawId === 'string' && record.activeDrawId ? record.activeDrawId : undefined;
  if (!drawId) throw new AppError(409, 'PARTY_REQUIRES_DRAW', 'Generate Secret Santa matching before starting the party.');
  if (record.status === 'cancelled' || record.status === 'completed' || record.revealState === 'completed') {
    throw new AppError(409, 'PARTY_EVENT_CLOSED', 'A completed or cancelled event cannot start a new Reveal Party.');
  }
  const { participantIds } = await assignmentRoster(eventId, drawId);
  await getParticipantNames(eventId, participantIds);
  const existing = await partyAt(eventId);
  if (existing?.drawId === drawId) return room(eventId, record, viewerId);
  if (existing?.state === 'completed') throw new AppError(409, 'PARTY_ALREADY_COMPLETED', 'This Reveal Party has already been completed.');

  const sessionId = randomUUID();
  const now = new Date().toISOString();
  const session = {
    PK: `EVENT#${eventId}`, SK: SESSION_SK, entityType: 'REVEAL_PARTY_SESSION',
    sessionId, drawId, hostUserId: String(record.ownerUserId), recipientOrder: shuffled(participantIds),
    currentRoundNumber: 0, totalRounds: participantIds.length, state: 'waiting', scores: {}, createdAt: now, updatedAt: now,
  };
  const eventState = record.revealState;
  const expectedSessionState = existing?.state;
  const expectedDraw = existing?.drawId;
  const oldSessionCondition = existing
    ? 'drawId = :oldDraw AND #state = :oldState'
    : undefined;
  const eventUpdateExpression = eventState === 'revealed'
    ? 'SET updatedAt = :now'
    : 'SET revealState = :revealed, updatedAt = :now';
  const eventCondition = eventState === 'revealed'
    ? 'activeDrawId = :draw AND revealState = :revealed'
    : 'activeDrawId = :draw AND (revealState = :notStarted OR attribute_not_exists(revealState))';
  const transaction: NonNullable<import('@aws-sdk/lib-dynamodb').TransactWriteCommandInput['TransactItems']> = [
    { Update: {
      TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: eventUpdateExpression, ConditionExpression: eventCondition,
      ExpressionAttributeValues: { ':draw': drawId, ':now': now, ':revealed': 'revealed', ':notStarted': 'not_started' },
    } },
    { Put: {
      TableName: mainTable(), Item: session,
      ConditionExpression: oldSessionCondition ?? 'attribute_not_exists(PK)',
      ...(existing ? { ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':oldDraw': expectedDraw, ':oldState': expectedSessionState } } : {}),
    } },
  ];
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: transaction }));
  } catch (error) {
    if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
      const fresh = await partyAt(eventId);
      if (fresh?.drawId === drawId) return room(eventId, await getEventRecord(eventId), viewerId);
      throw new AppError(409, 'PARTY_STATE_CHANGED', 'The event or Reveal Party changed while starting. Refresh and try again.');
    }
    throw error;
  }
  return buildRoom(eventId, session as PartyRecord, { ...record, revealState: 'revealed', activeDrawId: drawId }, viewerId);
};

const startNextRound = async (eventId: string, record: Record<string, unknown>, party: PartyRecord, viewerId: string, input: z.infer<typeof roundInput>) => {
  requireHost(record, viewerId);
  if (party.drawId !== record.activeDrawId) throw new AppError(409, 'PARTY_DRAW_CHANGED', 'The active draw changed. Start a new party session for the current draw.');
  if (party.state !== 'waiting' && party.state !== 'giver_revealed') throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The current gift round must be revealed before starting the next round.');
  const roundNumber = party.currentRoundNumber + 1;
  if (roundNumber > party.totalRounds) throw new AppError(409, 'PARTY_ROUNDS_COMPLETE', 'All gift rounds have already been played.');
  const recipientUserId = party.recipientOrder[roundNumber - 1];
  if (!recipientUserId) throw new AppError(409, 'PARTY_ROUND_INVALID', 'The next gift round is unavailable.');
  const recipientName = (await getParticipantNames(eventId, [recipientUserId])).get(recipientUserId)!;
  const giverUserId = await assignmentAnswer(eventId, party.drawId, recipientUserId);
  const clues = await automaticCluesForGiver(eventId, giverUserId);
  const now = new Date().toISOString();
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
        UpdateExpression: 'SET #state = :guessing, currentRoundNumber = :next, updatedAt = :now',
        ConditionExpression: '#state = :previousState AND currentRoundNumber = :previousRound AND drawId = :draw',
        ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: {
          ':guessing': 'guessing', ':previousState': party.state, ':previousRound': party.currentRoundNumber,
          ':next': roundNumber, ':now': now, ':draw': party.drawId,
        },
      } },
      { Put: {
        TableName: mainTable(), Item: {
          PK: `EVENT#${eventId}`, SK: roundKey(party.sessionId, roundNumber), entityType: 'REVEAL_PARTY_ROUND',
          sessionId: party.sessionId, drawId: party.drawId, roundNumber, recipientUserId, recipientName,
          ...(input.giftDescription?.trim() ? { giftDescription: input.giftDescription.trim() } : {}),
          clues, state: 'guessing', createdAt: now, stageVersion: 1,
        }, ConditionExpression: 'attribute_not_exists(PK)',
      } },
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'activeDrawId = :draw AND revealState = :revealed',
        ExpressionAttributeValues: { ':now': now, ':draw': party.drawId, ':revealed': 'revealed' },
      } },
    ] }));
  } catch (error) {
    if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
      throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The party state changed. Refresh before starting another round.');
    }
    throw error;
  }
  return room(eventId, { ...record, activeDrawId: party.drawId }, viewerId);
};

const submitGuess = async (eventId: string, record: Record<string, unknown>, party: PartyRecord, viewerId: string, optionId: string) => {
  if (party.drawId !== record.activeDrawId || party.state !== 'guessing' || party.currentRoundNumber < 1) {
    throw new AppError(409, 'GUESSING_CLOSED', 'This gift round is not accepting guesses.');
  }
  const round = await getRound(eventId, party.sessionId, party.currentRoundNumber);
  if (!round || round.state !== 'guessing') throw new AppError(409, 'GUESSING_CLOSED', 'This gift round is not accepting guesses.');
  const timeline = stageForRound(round);
  if (round.recipientUserId === viewerId) throw new AppError(403, 'RECIPIENT_CANNOT_GUESS', 'The gift recipient cannot guess who gave their own gift.');
  if (timeline.stagePhase !== 'guess') throw new AppError(409, 'GUESSING_CLOSED', 'Guesses are accepted only during a stage guessing window. Refresh the room for the current stage.');
  const priorGuesses = await queryRoundGuesses(eventId, party.sessionId, party.currentRoundNumber);
  if (priorGuesses.some((guess) => guess.guesserUserId === viewerId && guess.correct === true)) {
    throw new AppError(409, 'GUESS_ALREADY_CORRECT', 'You already guessed correctly for this gift and cannot score again.');
  }
  const candidates = party.recipientOrder.filter((userId) => userId !== round.recipientUserId);
  const guessedUserId = candidates.find((userId) => optionIdFor(party.sessionId, userId) === optionId);
  if (!guessedUserId) throw new AppError(400, 'INVALID_GUESS_OPTION', 'Choose an eligible participant from this round.');
  const answerGiverUserId = await resolveGiverForRecipient(eventId, party.drawId, round.recipientUserId);
  const now = new Date().toISOString();
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
        UpdateExpression: 'SET updatedAt = :now',
        ConditionExpression: '#state = :guessing AND currentRoundNumber = :round AND drawId = :draw',
        ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: {
          ':now': now, ':guessing': 'guessing', ':round': party.currentRoundNumber, ':draw': party.drawId,
        },
      } },
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${viewerId}` },
        UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: { ':now': now },
      } },
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'activeDrawId = :draw AND revealState = :revealed',
        ExpressionAttributeValues: { ':now': now, ':draw': party.drawId, ':revealed': 'revealed' },
      } },
      { Put: {
        TableName: mainTable(), Item: {
          PK: `EVENT#${eventId}`, SK: `${guessPrefix(party.sessionId, party.currentRoundNumber)}${timeline.stageNumber}#${viewerId}`,
          entityType: 'REVEAL_PARTY_GUESS', sessionId: party.sessionId, roundNumber: party.currentRoundNumber,
          guesserUserId: viewerId, guessedUserId, optionId, stageNumber: timeline.stageNumber,
          correct: guessedUserId === answerGiverUserId, updatedAt: now,
        },
      } },
    ] }));
  } catch (error) {
    if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
      throw new AppError(409, 'GUESSING_CLOSED', 'The guessing round closed before your guess was saved. Refresh the room.');
    }
    throw error;
  }
  return { submitted: true };
};

const resolveGiverForRecipient = async (eventId: string, drawId: string, recipientUserId: string) => assignmentAnswer(eventId, drawId, recipientUserId);

const closeRound = async (eventId: string, record: Record<string, unknown>, party: PartyRecord, viewerId: string) => {
  requireHost(record, viewerId);
  if (party.drawId !== record.activeDrawId || party.currentRoundNumber < 1) throw new AppError(409, 'PARTY_DRAW_CHANGED', 'The party round does not match the active draw.');
  if (party.state === 'results' || party.state === 'revealing' || party.state === 'giver_revealed') return room(eventId, record, viewerId);
  const roundNo = party.currentRoundNumber;
  if (party.state !== 'guessing' && party.state !== 'closing') throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'Only an open guessing round can be closed.');
  if (party.state === 'guessing') {
    const currentRound = await getRound(eventId, party.sessionId, roundNo);
    if (currentRound?.stageVersion === 1 && stageForRound(currentRound).stagePhase !== 'ended') {
      throw new AppError(409, 'ROUND_STILL_ACTIVE', 'The three clue and guessing stages must finish before the Host can close this round.');
    }
    try {
      const now = new Date().toISOString();
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
          UpdateExpression: 'SET #state = :closing, updatedAt = :now',
          ConditionExpression: '#state = :guessing AND currentRoundNumber = :round AND drawId = :draw',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':closing': 'closing', ':guessing': 'guessing', ':round': roundNo, ':draw': party.drawId, ':now': now },
        } },
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
          UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'activeDrawId = :draw AND revealState = :revealed',
          ExpressionAttributeValues: { ':now': now, ':draw': party.drawId, ':revealed': 'revealed' },
        } },
      ] }));
      party = { ...party, state: 'closing' };
    } catch (error) {
      if (!(error instanceof Error) || (error.name !== 'ConditionalCheckFailedException' && error.name !== 'TransactionCanceledException')) throw error;
      const latest = await partyAt(eventId);
      if (!latest || latest.sessionId !== party.sessionId || latest.currentRoundNumber !== roundNo || (latest.state !== 'closing' && latest.state !== 'results')) {
        throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The guessing round changed before it could close. Refresh the room.');
      }
      party = latest;
    }
  }
  if (party.state === 'closing') {
    const round = await getRound(eventId, party.sessionId, roundNo);
    if (!round) throw new AppError(409, 'PARTY_ROUND_INVALID', 'The current round could not be loaded.');
    const answerGiverUserId = await resolveGiverForRecipient(eventId, party.drawId, round.recipientUserId);
    const guesses = await queryRoundGuesses(eventId, party.sessionId, roundNo);
    const answer = {
      PK: `EVENT#${eventId}`, SK: resultKey(party.sessionId, roundNo), entityType: 'REVEAL_PARTY_PRIVATE_RESULT',
      sessionId: party.sessionId, roundNumber: roundNo, answerGiverUserId,
      guesses: [...new Set(guesses.flatMap((guess) => typeof guess.guesserUserId === 'string' ? [guess.guesserUserId] : []))].flatMap((guesserUserId) => {
        const attempts = guesses.filter((guess) => guess.guesserUserId === guesserUserId && typeof guess.guessedUserId === 'string')
          .sort((a, b) => Number(a.stageNumber ?? 1) - Number(b.stageNumber ?? 1));
        const earliestCorrect = attempts.find((guess) => guess.guessedUserId === answerGiverUserId);
        const selected = earliestCorrect ?? attempts.at(-1);
        return selected && typeof selected.guessedUserId === 'string'
          ? [{ guesserUserId, guessedUserId: selected.guessedUserId, stageNumber: Number(selected.stageNumber ?? (round.stageVersion === 1 ? 1 : 3)), correct: selected.guessedUserId === answerGiverUserId }]
          : [];
      }),
      closedAt: new Date().toISOString(),
    };
    try {
      await dynamo.send(new PutCommand({ TableName: vaultTable(), Item: answer, ConditionExpression: 'attribute_not_exists(PK)' }));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
    }
    const storedAnswer = await recordAt(vaultTable(), eventId, resultKey(party.sessionId, roundNo));
    if (!storedAnswer || typeof storedAnswer.answerGiverUserId !== 'string' || !Array.isArray(storedAnswer.guesses)) {
      throw new AppError(503, 'PARTY_RESULTS_UNAVAILABLE', 'Round results could not be saved safely. The Host can retry closing the round.');
    }
    try {
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
          UpdateExpression: 'SET #state = :results, updatedAt = :now',
          ConditionExpression: '#state = :closing AND currentRoundNumber = :round AND drawId = :draw',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':results': 'results', ':closing': 'closing', ':round': roundNo, ':draw': party.drawId, ':now': new Date().toISOString() },
        } },
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: roundKey(party.sessionId, roundNo) },
          UpdateExpression: 'SET #state = :results, closedAt = :now',
          ConditionExpression: '#state = :guessing', ExpressionAttributeNames: { '#state': 'state' },
          ExpressionAttributeValues: { ':results': 'results', ':guessing': 'guessing', ':now': new Date().toISOString() },
        } },
      ] }));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    }
  }
  return room(eventId, record, viewerId);
};

const revealGiver = async (eventId: string, record: Record<string, unknown>, party: PartyRecord, viewerId: string) => {
  requireHost(record, viewerId);
  if (party.drawId !== record.activeDrawId) throw new AppError(409, 'PARTY_DRAW_CHANGED', 'The active draw changed. Refresh the party room.');
  if (party.state === 'giver_revealed') return room(eventId, record, viewerId);
  if (party.state !== 'results' && party.state !== 'revealing') throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'Close the guessing round before revealing the giver.');
  const roundNo = party.currentRoundNumber;
  if (party.state === 'results') {
    try {
      const now = new Date().toISOString();
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
          UpdateExpression: 'SET #state = :revealing, updatedAt = :now',
          ConditionExpression: '#state = :results AND currentRoundNumber = :round AND drawId = :draw',
          ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':revealing': 'revealing', ':results': 'results', ':round': roundNo, ':draw': party.drawId, ':now': now },
        } },
        { Update: {
          TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
          UpdateExpression: 'SET updatedAt = :now', ConditionExpression: 'activeDrawId = :draw AND revealState = :revealed',
          ExpressionAttributeValues: { ':now': now, ':draw': party.drawId, ':revealed': 'revealed' },
        } },
      ] }));
    } catch (error) {
      if (!(error instanceof Error) || (error.name !== 'ConditionalCheckFailedException' && error.name !== 'TransactionCanceledException')) throw error;
      const latest = await partyAt(eventId);
      if (!latest || latest.sessionId !== party.sessionId || latest.currentRoundNumber !== roundNo || (latest.state !== 'revealing' && latest.state !== 'giver_revealed')) {
        throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The round state changed before revealing. Refresh the room.');
      }
      party = latest;
    }
  }
  if (party.state === 'giver_revealed') return room(eventId, record, viewerId);
  const result = await recordAt(vaultTable(), eventId, resultKey(party.sessionId, roundNo));
  const round = await getRound(eventId, party.sessionId, roundNo);
  if (!result || typeof result.answerGiverUserId !== 'string' || !Array.isArray(result.guesses) || !round) {
    throw new AppError(503, 'PARTY_RESULTS_UNAVAILABLE', 'The round answer is unavailable. The Host can retry the reveal.');
  }
  const rawGuesses = result.guesses as Array<{ guesserUserId?: unknown; guessedUserId?: unknown; correct?: unknown; stageNumber?: unknown }>;
  const names = await getParticipantNames(eventId, [round.recipientUserId, result.answerGiverUserId, ...rawGuesses.flatMap((guess) => [
    ...(typeof guess.guesserUserId === 'string' ? [guess.guesserUserId] : []),
    ...(typeof guess.guessedUserId === 'string' ? [guess.guessedUserId] : []),
  ])]);
  const publicResults: RevealPartyGuessResult[] = rawGuesses.flatMap((guess) => {
    if (typeof guess.guesserUserId !== 'string' || typeof guess.guessedUserId !== 'string') return [];
    const correct = guess.correct === true;
    const pointsAwarded = correct ? pointsForStage(Number(guess.stageNumber) || 3) : 0;
    return [{ guesserName: names.get(guess.guesserUserId)!, guessedName: names.get(guess.guessedUserId)!, correct, pointsAwarded }];
  });
  const giverDisplayName = names.get(result.answerGiverUserId);
  if (!giverDisplayName) throw new AppError(409, 'PARTY_ANSWER_UNAVAILABLE', 'The giver display name is unavailable.');
  for (const guess of rawGuesses) {
    if (guess.correct !== true || typeof guess.guesserUserId !== 'string') continue;
    try {
      await dynamo.send(new PutCommand({ TableName: mainTable(), Item: {
        PK: `EVENT#${eventId}`, SK: `${scorePrefix(party.sessionId)}${String(roundNo).padStart(6, '0')}#${guess.guesserUserId}`,
        entityType: 'REVEAL_PARTY_POINT', sessionId: party.sessionId, roundNumber: roundNo, userId: guess.guesserUserId,
        points: pointsForStage(Number(rawGuesses.find((row) => row.guesserUserId === guess.guesserUserId)?.stageNumber) || 3),
      }, ConditionExpression: 'attribute_not_exists(PK)' }));
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error;
    }
  }
  const now = new Date().toISOString();
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
        UpdateExpression: 'SET #state = :revealed, updatedAt = :now',
        ConditionExpression: '#state = :revealing AND currentRoundNumber = :round AND drawId = :draw',
        ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':revealed': 'giver_revealed', ':revealing': 'revealing', ':round': roundNo, ':draw': party.drawId, ':now': now },
      } },
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: roundKey(party.sessionId, roundNo) },
        UpdateExpression: 'SET #state = :revealed, giverDisplayName = :giver, publicResults = :publicResults, revealedAt = :now',
        ConditionExpression: '#state = :resultsState', ExpressionAttributeNames: { '#state': 'state' },
        ExpressionAttributeValues: { ':revealed': 'giver_revealed', ':resultsState': 'results', ':giver': giverDisplayName, ':now': now, ':publicResults': publicResults },
      } },
    ] }));
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    const latest = await partyAt(eventId);
    if (latest?.state !== 'giver_revealed') throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The party changed while revealing the giver. Refresh the room.');
  }
  return room(eventId, await getEventRecord(eventId), viewerId);
};

const completeParty = async (eventId: string, record: Record<string, unknown>, party: PartyRecord, viewerId: string) => {
  requireHost(record, viewerId);
  if (party.state === 'completed') return room(eventId, record, viewerId);
  if (party.state !== 'giver_revealed' || party.currentRoundNumber !== party.totalRounds) {
    throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'Reveal every gift round before ending Reveal Party.');
  }
  const now = new Date().toISOString();
  try {
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: SESSION_SK },
        UpdateExpression: 'SET #state = :completed, updatedAt = :now',
        ConditionExpression: '#state = :revealed AND currentRoundNumber = :round AND drawId = :draw',
        ExpressionAttributeNames: { '#state': 'state' }, ExpressionAttributeValues: { ':completed': 'completed', ':revealed': 'giver_revealed', ':round': party.currentRoundNumber, ':draw': party.drawId, ':now': now },
      } },
      { Update: {
        TableName: mainTable(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET revealState = :completed, #status = :completed, updatedAt = :now',
        ConditionExpression: 'activeDrawId = :draw AND (revealState = :revealed OR revealState = :completed OR attribute_not_exists(revealState))',
        ExpressionAttributeNames: { '#status': 'status' }, ExpressionAttributeValues: { ':completed': 'completed', ':revealed': 'revealed', ':draw': party.drawId, ':now': now },
      } },
    ] }));
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') throw error;
    const latest = await partyAt(eventId);
    if (latest?.state !== 'completed') throw new AppError(409, 'INVALID_PARTY_TRANSITION', 'The party or event changed before completion. Refresh and try again.');
  }
  return room(eventId, await getEventRecord(eventId), viewerId);
};

export const handleRevealParty = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  await requireEventParticipant(eventId, principal);
  const method = event.requestContext.http.method;
  const path = event.rawPath ?? '';

  if (method === 'GET' && path.endsWith('/reveal-party')) return room(eventId, record, principal.userId);
  if (method !== 'POST') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  if (path.endsWith('/reveal-party/start')) {
    parseJsonBody(event, emptyInput);
    return startParty(eventId, record, principal.userId);
  }
  if (path.endsWith('/reveal-party/guess')) {
    const input = parseJsonBody(event, guessInput);
    const party = await partyAt(eventId);
    if (!party) throw new AppError(409, 'PARTY_NOT_STARTED', 'The Host has not started Reveal Party yet.');
    return submitGuess(eventId, record, party, principal.userId, input.optionId);
  }
  if (path.endsWith('/reveal-party/complete')) {
    parseJsonBody(event, emptyInput);
    const party = await partyAt(eventId);
    if (!party) throw new AppError(409, 'PARTY_NOT_STARTED', 'The Host has not started Reveal Party yet.');
    return completeParty(eventId, record, party, principal.userId);
  }
  if (path.endsWith('/reveal-party/rounds/next')) {
    const input = parseJsonBody(event, roundInput);
    const party = await partyAt(eventId);
    if (!party) throw new AppError(409, 'PARTY_NOT_STARTED', 'The Host has not started Reveal Party yet.');
    return startNextRound(eventId, record, party, principal.userId, input);
  }
  if (path.endsWith('/reveal-party/rounds/close')) {
    parseJsonBody(event, emptyInput);
    const party = await partyAt(eventId);
    if (!party) throw new AppError(409, 'PARTY_NOT_STARTED', 'The Host has not started Reveal Party yet.');
    return closeRound(eventId, record, party, principal.userId);
  }
  if (path.endsWith('/reveal-party/rounds/reveal')) {
    parseJsonBody(event, emptyInput);
    const party = await partyAt(eventId);
    if (!party) throw new AppError(409, 'PARTY_NOT_STARTED', 'The Host has not started Reveal Party yet.');
    return revealGiver(eventId, record, party, principal.userId);
  }
  throw new AppError(404, 'NOT_FOUND', 'Reveal Party route not found.');
};

export const handler = handle(handleRevealParty);
