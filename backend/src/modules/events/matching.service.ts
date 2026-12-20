import { randomUUID } from 'node:crypto';
import type { EventAssignmentView, EventMatchingStatus, EventQuestionnaireAnswers, EventRestriction } from '@sss/shared';
import { AppError } from '../../shared/http';
import {
  MAX_EXCLUSIONS,
  MAX_MATCHING_PARTICIPANTS,
  solveSecretSantaMatching,
  type ExclusionPair,
} from './matching-algorithm';
import { DRAW_LEASE_MS, type DynamoMatchingRepository } from './matching.repository';
import type { DynamoParticipantRepository } from './participant.repository';
import { resolveParticipantDisplayName, usableDisplayName } from './display-name';
import type { QuestionnaireService } from './questionnaire.service';

const hasActiveDraw = (record: Record<string, unknown>): string | undefined =>
  typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0 ? record.activeDrawId : undefined;

const isActiveLease = (record: Record<string, unknown>, nowMs: number): boolean =>
  record.drawInProgress === true &&
  typeof record.drawLeaseExpiresAt === 'number' &&
  record.drawLeaseExpiresAt >= nowMs;

const hasMeaningfulAnswer = (value: unknown): boolean => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.some(hasMeaningfulAnswer);
  if (value && typeof value === 'object') return Object.values(value).some(hasMeaningfulAnswer);
  return false;
};

const hasQuestionnaireContent = (answers: EventQuestionnaireAnswers): boolean => [
  answers.interests,
  answers.interestsOther,
  answers.preferredGiftCategories,
  answers.preferredGiftCategoriesOther,
  answers.favouriteColours,
  answers.favouriteColoursOther,
  answers.giftCategoriesToAvoid,
  answers.giftAvoidanceDetails,
  answers.hobbies,
  answers.hobbiesOther,
  answers.additionalInformation,
  answers.customAnswers,
  answers.legacyAnswers,
].some(hasMeaningfulAnswer);

const safeSharedQuestionnaire = (answers: EventQuestionnaireAnswers): EventQuestionnaireAnswers => {
  const legacy = answers.legacyAnswers;
  const safeLegacy = legacy ? {
    ...(typeof legacy.giftPreferences === 'string' ? { giftPreferences: legacy.giftPreferences } : {}),
    ...(typeof legacy.favouriteColours === 'string' ? { favouriteColours: legacy.favouriteColours } : {}),
    ...(typeof legacy.hobbiesInterests === 'string' ? { hobbiesInterests: legacy.hobbiesInterests } : {}),
    ...(typeof legacy.giftDislikes === 'string' ? { giftDislikes: legacy.giftDislikes } : {}),
    ...(typeof legacy.additionalInformation === 'string' ? { additionalInformation: legacy.additionalInformation } : {}),
    ...(legacy.budgetPreference && typeof legacy.budgetPreference === 'object' ? {
      budgetPreference: {
        ...(typeof legacy.budgetPreference.min === 'number' ? { min: legacy.budgetPreference.min } : {}),
        ...(typeof legacy.budgetPreference.max === 'number' ? { max: legacy.budgetPreference.max } : {}),
      },
    } : {}),
    ...(legacy.customAnswers && typeof legacy.customAnswers === 'object' ? {
      customAnswers: Object.fromEntries(Object.entries(legacy.customAnswers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
    } : {}),
    ...(typeof legacy.consentToShareGiftPreferences === 'boolean' ? { consentToShareGiftPreferences: legacy.consentToShareGiftPreferences } : {}),
  } : undefined;

  return {
    schemaVersion: 2,
    interests: answers.interests,
    ...(typeof answers.interestsOther === 'string' ? { interestsOther: answers.interestsOther } : {}),
    preferredGiftCategories: answers.preferredGiftCategories,
    ...(typeof answers.preferredGiftCategoriesOther === 'string' ? { preferredGiftCategoriesOther: answers.preferredGiftCategoriesOther } : {}),
    favouriteColours: answers.favouriteColours,
    ...(typeof answers.favouriteColoursOther === 'string' ? { favouriteColoursOther: answers.favouriteColoursOther } : {}),
    giftCategoriesToAvoid: answers.giftCategoriesToAvoid,
    ...(typeof answers.giftAvoidanceDetails === 'string' ? { giftAvoidanceDetails: answers.giftAvoidanceDetails } : {}),
    hobbies: answers.hobbies,
    ...(typeof answers.hobbiesOther === 'string' ? { hobbiesOther: answers.hobbiesOther } : {}),
    additionalInformation: answers.additionalInformation,
    customAnswers: answers.customAnswers,
    consentToShareGiftPreferences: true,
    ...(safeLegacy && Object.keys(safeLegacy).length ? { legacyAnswers: safeLegacy } : {}),
  };
};

export class MatchingService {
  constructor(
    private readonly matchingRepository: DynamoMatchingRepository,
    private readonly participantRepository: DynamoParticipantRepository,
    private readonly now: () => number = () => Date.now(),
    private readonly questionnaireService?: Pick<QuestionnaireService, 'getAnswers'>,
  ) {}

  private async resolveParticipantDisplayNames(
    records: Array<Record<string, unknown>>,
  ): Promise<Map<string, string>> {
    const missingIds = records.flatMap((record) =>
      typeof record.userId === 'string' && !usableDisplayName(record.displayName) ? [record.userId] : [],
    );
    const profileNames = missingIds.length > 0
      ? await this.participantRepository.getProfileNames(missingIds)
      : new Map<string, string>();
    const resolved = new Map<string, string>();
    for (const record of records) {
      if (typeof record.userId !== 'string') continue;
      const name = resolveParticipantDisplayName(record.displayName, profileNames.get(record.userId));
      resolved.set(record.userId, name);
    }
    return resolved;
  }

  async listRestrictions(eventId: string): Promise<EventRestriction[]> {
    const [participants, exclusions] = await Promise.all([
      this.participantRepository.list(eventId),
      this.matchingRepository.listExclusions(eventId),
    ]);
    const displayNames = await this.resolveParticipantDisplayNames(participants);
    return exclusions.map((item) => ({
      giverUserId: item.giverUserId,
      giverDisplayName: displayNames.get(item.giverUserId) ?? 'Event participant',
      excludedUserId: item.excludedUserId,
      excludedDisplayName: displayNames.get(item.excludedUserId) ?? 'Event participant',
      createdAt: item.createdAt,
    }));
  }

  async addRestriction(
    eventId: string,
    eventRecord: Record<string, unknown>,
    input: { giverUserId: string; excludedUserId: string; mutual?: boolean },
    actorUserId: string,
  ): Promise<EventRestriction[]> {
    if (hasActiveDraw(eventRecord)) {
      throw new AppError(409, 'EVENT_MATCHED', 'Restrictions cannot be changed after Secret Santa matching has been generated.');
    }
    if (input.giverUserId === input.excludedUserId) {
      throw new AppError(400, 'INVALID_REQUEST', 'A participant is already prevented from matching with themselves.');
    }

    const [participants, existing] = await Promise.all([
      this.participantRepository.list(eventId),
      this.matchingRepository.listExclusions(eventId),
    ]);
    const participantIds = new Set(
      participants.flatMap((item) => (typeof item.userId === 'string' ? [item.userId] : [])),
    );
    if (!participantIds.has(input.giverUserId) || !participantIds.has(input.excludedUserId)) {
      throw new AppError(400, 'INVALID_REQUEST', 'Both users must be joined participants of this event.');
    }

    const existingKeys = new Set(existing.map((item) => `${item.giverUserId}\u0000${item.excludedUserId}`));
    const requested: ExclusionPair[] = [
      { giverUserId: input.giverUserId, excludedUserId: input.excludedUserId },
      ...(input.mutual ? [{ giverUserId: input.excludedUserId, excludedUserId: input.giverUserId }] : []),
    ];
    const toAdd = requested.filter((pair) => !existingKeys.has(`${pair.giverUserId}\u0000${pair.excludedUserId}`));
    if (toAdd.length === 0) {
      throw new AppError(409, 'RESTRICTION_EXISTS', 'This exclusion restriction already exists.');
    }
    if (existing.length + toAdd.length > MAX_EXCLUSIONS) {
      throw new AppError(400, 'TOO_MANY_EXCLUSIONS', `Events support up to ${MAX_EXCLUSIONS} exclusions.`);
    }

    const createdAt = new Date(this.now()).toISOString();
    try {
      await this.matchingRepository.addExclusions(eventId, toAdd, actorUserId, createdAt);
    } catch (error) {
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
        throw new AppError(409, 'RESTRICTION_CONFLICT', 'The event matching state or restrictions changed. Refresh and try again.');
      }
      throw error;
    }
    return this.listRestrictions(eventId);
  }

  async removeRestriction(
    eventId: string,
    eventRecord: Record<string, unknown>,
    giverUserId: string,
    excludedUserId: string,
  ): Promise<{ removed: true }> {
    if (hasActiveDraw(eventRecord)) {
      throw new AppError(409, 'EVENT_MATCHED', 'Restrictions cannot be changed after Secret Santa matching has been generated.');
    }
    try {
      await this.matchingRepository.removeExclusion(eventId, giverUserId, excludedUserId);
    } catch (error) {
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
        throw new AppError(409, 'RESTRICTION_CONFLICT', 'The restriction could not be removed because it no longer exists or matching has already been generated.');
      }
      throw error;
    }
    return { removed: true };
  }

  async getStatus(eventId: string, eventRecord: Record<string, unknown>): Promise<EventMatchingStatus> {
    const eventHostId = typeof eventRecord.ownerUserId === 'string' ? eventRecord.ownerUserId : undefined;
    if (!hasActiveDraw(eventRecord) && eventHostId) await this.participantRepository.ensureHostParticipant(eventId, eventHostId);
    const [participants, exclusions] = await Promise.all([
      this.participantRepository.list(eventId),
      this.matchingRepository.listExclusions(eventId),
    ]);
    const generated = Boolean(hasActiveDraw(eventRecord));
    const drawInProgress = !generated && isActiveLease(eventRecord, this.now());
    const participantCount = generated && typeof eventRecord.drawParticipantCount === 'number'
      ? eventRecord.drawParticipantCount
      : participants.filter((item) => typeof item.userId === 'string').length;
    const generatedAt = generated && typeof eventRecord.drawGeneratedAt === 'string'
      ? eventRecord.drawGeneratedAt
      : undefined;
    const hostUserId = typeof eventRecord.ownerUserId === 'string' ? eventRecord.ownerUserId : undefined;
    const hostRematchRequired = generated && hostUserId
      ? !(await this.matchingRepository.getActiveAssignment(eventId, String(eventRecord.activeDrawId), hostUserId))
      : false;

    return {
      generated,
      drawInProgress,
      participantCount,
      maxParticipants: MAX_MATCHING_PARTICIPANTS,
      exclusionCount: exclusions.length,
      canGenerate: !generated && !drawInProgress && participantCount >= 2 && participantCount <= MAX_MATCHING_PARTICIPANTS,
      ...(generatedAt ? { generatedAt } : {}),
      ...(generated ? { hostRematchRequired } : {}),
    };
  }

  async includeHostAndRematch(eventId: string, eventRecord: Record<string, unknown>): Promise<EventMatchingStatus> {
    const previousDrawId = hasActiveDraw(eventRecord);
    const hostUserId = typeof eventRecord.ownerUserId === 'string' ? eventRecord.ownerUserId : undefined;
    if (!previousDrawId || !hostUserId) throw new AppError(409, 'HOST_REMATCH_NOT_REQUIRED', 'This event does not have an active draw that needs Host inclusion.');
    if (isActiveLease(eventRecord, this.now())) throw new AppError(409, 'MATCHING_IN_PROGRESS', 'Matching generation is already in progress.');
    if (await this.matchingRepository.getActiveAssignment(eventId, previousDrawId, hostUserId)) {
      throw new AppError(409, 'HOST_ALREADY_IN_DRAW', 'The Host already has an assignment in the active draw.');
    }

    const drawId = randomUUID();
    let lock: { participantVersion: number; exclusionVersion: number };
    try {
      lock = await this.matchingRepository.acquireRematchLock(eventId, previousDrawId, drawId, this.now(), this.now() + DRAW_LEASE_MS);
    } catch (error) {
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') {
        throw new AppError(409, 'MATCHING_CONFLICT', 'The active draw changed or another generation is in progress. Refresh and try again.');
      }
      throw error;
    }
    let activated = false;
    try {
      const [participants, exclusions, hostParticipant] = await Promise.all([
        this.participantRepository.list(eventId),
        this.matchingRepository.listExclusions(eventId),
        this.participantRepository.get(eventId, hostUserId),
      ]);
      const joined = participants.some((item) => item.userId === hostUserId);
      const profileNames = !joined ? await this.participantRepository.getProfileNames([hostUserId]) : new Map<string, string>();
      const roster = joined ? participants : [...participants, {
        userId: hostUserId,
        ...(profileNames.get(hostUserId) ? { displayName: profileNames.get(hostUserId) } : {}),
        joinedAt: new Date(this.now()).toISOString(),
      }];
      const participantIds = roster.flatMap((item) => typeof item.userId === 'string' ? [item.userId] : []);
      if (participantIds.length > MAX_MATCHING_PARTICIPANTS) throw new AppError(400, 'TOO_MANY_PARTICIPANTS', `Matching supports up to ${MAX_MATCHING_PARTICIPANTS} participants per event.`);
      if (exclusions.length > MAX_EXCLUSIONS) throw new AppError(400, 'TOO_MANY_EXCLUSIONS', `Events support up to ${MAX_EXCLUSIONS} exclusions.`);
      const solved = solveSecretSantaMatching(participantIds, exclusions);
      if (!solved.ok) throw new AppError(solved.reason === 'IMPOSSIBLE' ? 409 : 400, `MATCHING_${solved.reason}`, solved.message);

      const generatedAt = new Date(this.now()).toISOString();
      await this.matchingRepository.writeStagedAssignments(eventId, drawId, solved.assignments, generatedAt);
      const nextParticipantVersion = lock.participantVersion + (joined ? 0 : 1);
      await this.matchingRepository.activateRematch({
        eventId, previousDrawId, drawId, nowMs: this.now(), participantCount: solved.assignments.length,
        expectedParticipantVersion: lock.participantVersion, nextParticipantVersion,
        expectedExclusionVersion: lock.exclusionVersion, generatedAt,
        ...(!joined ? { hostParticipant: {
          userId: hostUserId,
          ...(typeof hostParticipant?.displayName === 'string' && hostParticipant.displayName.trim()
            ? { displayName: hostParticipant.displayName.trim() }
            : profileNames.get(hostUserId) ? { displayName: profileNames.get(hostUserId) } : {}),
          joinedAt: typeof hostParticipant?.joinedAt === 'string' ? hostParticipant.joinedAt : generatedAt,
        } } : {}),
      });
      activated = true;
      return this.getStatus(eventId, { ...eventRecord, activeDrawId: drawId, drawParticipantCount: solved.assignments.length, drawGeneratedAt: generatedAt });
    } catch (error) {
      if (error instanceof Error && (error.name === 'ConditionalCheckFailedException' || error.name === 'TransactionCanceledException')) {
        throw new AppError(409, 'MATCHING_STATE_CHANGED', 'The event changed while the Host inclusion draw was being prepared. The previous draw remains active; refresh and try again.');
      }
      throw error;
    } finally {
      if (!activated) await this.matchingRepository.releaseRematchLock(eventId, previousDrawId, drawId);
    }
  }

  async generateMatching(eventId: string, eventRecord: Record<string, unknown>): Promise<EventMatchingStatus> {
    const nowMs = this.now();
    if (hasActiveDraw(eventRecord)) {
      throw new AppError(409, 'MATCHING_ALREADY_EXISTS', 'Secret Santa matching has already been generated for this event.');
    }
    if (isActiveLease(eventRecord, nowMs)) {
      throw new AppError(409, 'MATCHING_IN_PROGRESS', 'Secret Santa matching generation is already in progress.');
    }

    if (typeof eventRecord.ownerUserId === 'string') {
      await this.participantRepository.ensureHostParticipant(eventId, eventRecord.ownerUserId);
    }

    // Enforce participant limit at API/service boundary before acquiring a lock.
    const initialParticipants = await this.participantRepository.list(eventId);
    const initialIds = initialParticipants.flatMap((item) => (typeof item.userId === 'string' ? [item.userId] : []));
    if (initialIds.length < 2) {
      throw new AppError(400, 'INSUFFICIENT_PARTICIPANTS', 'At least 2 joined participants are required to generate matching.');
    }
    if (initialIds.length > MAX_MATCHING_PARTICIPANTS) {
      throw new AppError(400, 'TOO_MANY_PARTICIPANTS', `Matching supports up to ${MAX_MATCHING_PARTICIPANTS} participants per event.`);
    }

    const drawId = randomUUID();
    const leaseExpiresAtMs = nowMs + DRAW_LEASE_MS;
    let lock: { participantVersion: number; exclusionVersion: number };
    try {
      lock = await this.matchingRepository.acquireDrawLock(eventId, drawId, nowMs, leaseExpiresAtMs);
    } catch (error) {
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') {
        throw new AppError(409, 'MATCHING_CONFLICT', 'Matching is already generated or currently in progress. Refresh and try again.');
      }
      throw error;
    }

    let activated = false;
    try {
      const [participants, exclusions] = await Promise.all([
        this.participantRepository.list(eventId),
        this.matchingRepository.listExclusions(eventId),
      ]);
      const participantIds = participants.flatMap((item) => (typeof item.userId === 'string' ? [item.userId] : []));
      if (participantIds.length < 2) {
        throw new AppError(400, 'INSUFFICIENT_PARTICIPANTS', 'At least 2 joined participants are required to generate matching.');
      }
      if (participantIds.length > MAX_MATCHING_PARTICIPANTS) {
        throw new AppError(400, 'TOO_MANY_PARTICIPANTS', `Matching supports up to ${MAX_MATCHING_PARTICIPANTS} participants per event.`);
      }
      if (exclusions.length > MAX_EXCLUSIONS) {
        throw new AppError(400, 'TOO_MANY_EXCLUSIONS', `Matching supports up to ${MAX_EXCLUSIONS} exclusions per event.`);
      }

      const solved = solveSecretSantaMatching(participantIds, exclusions);
      if (!solved.ok) {
        const status = solved.reason === 'IMPOSSIBLE' ? 409 : 400;
        throw new AppError(status, `MATCHING_${solved.reason}`, solved.message);
      }

      const generatedAt = new Date(this.now()).toISOString();
      await this.matchingRepository.writeStagedAssignments(eventId, drawId, solved.assignments, generatedAt);

      try {
        await this.matchingRepository.activateDraw({
          eventId,
          drawId,
          nowMs: this.now(),
          participantCount: solved.assignments.length,
          expectedParticipantVersion: lock.participantVersion,
          expectedExclusionVersion: lock.exclusionVersion,
          generatedAt,
        });
        activated = true;
      } catch (error) {
        if (error instanceof Error && error.name === 'ConditionalCheckFailedException') {
          throw new AppError(
            409,
            'MATCHING_STATE_CHANGED',
            'Participants, restrictions, or matching lock changed during generation. No assignments were activated. Refresh and try again.',
          );
        }
        throw error;
      }

      return {
        generated: true,
        drawInProgress: false,
        participantCount: solved.assignments.length,
        maxParticipants: MAX_MATCHING_PARTICIPANTS,
        exclusionCount: exclusions.length,
        canGenerate: false,
        generatedAt,
      };
    } finally {
      if (!activated) {
        await this.matchingRepository.releaseDrawLock(eventId, drawId);
      }
    }
  }

  async getMyAssignment(
    eventId: string,
    eventRecord: Record<string, unknown>,
    giverUserId: string,
  ): Promise<EventAssignmentView> {
    const activeDrawId = hasActiveDraw(eventRecord);
    if (!activeDrawId) {
      throw new AppError(404, 'MATCHING_NOT_GENERATED', 'Secret Santa matching has not been generated for this event yet.');
    }

    const assignment = await this.matchingRepository.getActiveAssignment(eventId, activeDrawId, giverUserId);
    if (!assignment) {
      throw new AppError(404, 'ASSIGNMENT_NOT_FOUND', 'No assignment was found for your account in this event.');
    }

    const recipientParticipant = await this.participantRepository.get(eventId, assignment.recipientUserId);
    let profileName: string | undefined;
    if (!usableDisplayName(recipientParticipant?.displayName)) {
      const profileNames = await this.participantRepository.getProfileNames([assignment.recipientUserId]);
      profileName = profileNames.get(assignment.recipientUserId);
    }
    let recipientQuestionnaireStatus: EventAssignmentView['recipientQuestionnaireStatus'] = 'UNAVAILABLE';
    let sharedQuestionnaire: EventQuestionnaireAnswers | undefined;
    if (recipientParticipant && recipientParticipant.questionnaireStatus !== 'SUBMITTED') {
      recipientQuestionnaireStatus = 'NOT_COMPLETED';
    } else if (recipientParticipant?.questionnaireStatus === 'SUBMITTED' && this.questionnaireService) {
      try {
        const recipientQuestionnaire = await this.questionnaireService.getAnswers(eventId, assignment.recipientUserId);
        if (recipientQuestionnaire) {
          if (recipientQuestionnaire.consentToShareGiftPreferences !== true) {
            recipientQuestionnaireStatus = 'NOT_SHARED';
          } else if (hasQuestionnaireContent(recipientQuestionnaire)) {
            recipientQuestionnaireStatus = 'SHARED';
            sharedQuestionnaire = safeSharedQuestionnaire(recipientQuestionnaire);
          }
        }
      } catch {
        // A questionnaire read failure is distinct from a participant choosing not to share.
        recipientQuestionnaireStatus = 'UNAVAILABLE';
      }
    }

    return {
      eventId,
      eventName: typeof eventRecord.name === 'string' && eventRecord.name.trim() ? eventRecord.name.trim() : 'Secret Santa Event',
      recipientDisplayName: resolveParticipantDisplayName(recipientParticipant?.displayName, profileName),
      minBudget: typeof eventRecord.minBudget === 'number' ? eventRecord.minBudget : 0,
      maxBudget: typeof eventRecord.maxBudget === 'number' ? eventRecord.maxBudget : 0,
      currency: typeof eventRecord.currency === 'string' ? eventRecord.currency : 'INR',
      eventDate: typeof eventRecord.eventDate === 'string' ? eventRecord.eventDate : '',
      generatedAt: typeof eventRecord.drawGeneratedAt === 'string' ? eventRecord.drawGeneratedAt : assignment.createdAt,
      recipientQuestionnaireStatus,
      ...(sharedQuestionnaire ? { recipientQuestionnaire: sharedQuestionnaire } : {}),
    };
  }
}
