import type { EventParticipant } from '@sss/shared';
import { AppError } from '../../shared/http';
import type { DynamoParticipantRepository } from './participant.repository';
import { resolveParticipantDisplayName, usableDisplayName } from './display-name';

export class ParticipantService {
  constructor(private readonly repository: DynamoParticipantRepository) {}

  async list(eventId: string, includeHostDetails: boolean, hostUserId?: string): Promise<EventParticipant[]> {
    const records = await this.repository.list(eventId);
    const valid = records.filter(
      (record): record is Record<string, unknown> & { userId: string; joinedAt: string } =>
        typeof record.userId === 'string' && typeof record.joinedAt === 'string',
    );
    const missingNameIds = valid
      .filter((record) => !usableDisplayName(record.displayName))
      .map((record) => record.userId);
    const profileNames = missingNameIds.length > 0
      ? await this.repository.getProfileNames(missingNameIds)
      : new Map<string, string>();

    return valid.map((record) => {
      const displayName = resolveParticipantDisplayName(record.displayName, profileNames.get(record.userId));
      return includeHostDetails ? {
        userId: record.userId,
        ...(displayName ? { displayName } : {}),
        ...(hostUserId && record.userId === hostUserId ? { isHost: true } : {}),
        joinedAt: record.joinedAt,
        questionnaireStatus: record.questionnaireStatus === 'SUBMITTED' ? 'SUBMITTED' as const : 'NOT_STARTED' as const,
        ...(typeof record.questionnaireUpdatedAt === 'string' ? { questionnaireUpdatedAt: record.questionnaireUpdatedAt } : {}),
      } : {
        displayName,
        ...(hostUserId && record.userId === hostUserId ? { isHost: true } : {}),
      };
    });
  }

  async getSelf(eventId: string, userId: string): Promise<{
    userId: string;
    displayName: string;
    questionnaireStatus: 'NOT_STARTED' | 'SUBMITTED';
  }> {
    const record = await this.repository.get(eventId, userId);
    if (!record) throw new AppError(403, 'FORBIDDEN', 'Join this event before accessing participant details.');
    const explicit = usableDisplayName(record.displayName);
    if (explicit) return {
      userId,
      displayName: explicit,
      questionnaireStatus: record.questionnaireStatus === 'SUBMITTED' ? 'SUBMITTED' : 'NOT_STARTED',
    };
    const profileNames = await this.repository.getProfileNames([userId]);
    return {
      userId,
      displayName: resolveParticipantDisplayName(record.displayName, profileNames.get(userId)),
      questionnaireStatus: record.questionnaireStatus === 'SUBMITTED' ? 'SUBMITTED' : 'NOT_STARTED',
    };
  }

  async updateSelf(eventId: string, userId: string, displayName: string): Promise<{ userId: string; displayName: string; updatedAt: string }> {
    await this.repository.updateDisplayName(eventId, userId, displayName);
    return { userId, displayName, updatedAt: new Date().toISOString() };
  }

  async remove(eventId: string, userId: string): Promise<{ userId: string; removed: true }> {
    if (!(await this.repository.get(eventId, userId))) throw new AppError(404, 'NOT_FOUND', 'Event participant not found.');
    try {
      await this.repository.remove(eventId, userId);
    } catch (error) {
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
        throw new AppError(409, 'EVENT_MATCHED', 'Participants cannot be removed after Secret Santa matching has been generated.');
      }
      throw error;
    }
    return { userId, removed: true };
  }
}
