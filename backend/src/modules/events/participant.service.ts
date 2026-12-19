import type { EventParticipant } from '@sss/shared';
import { AppError } from '../../shared/http';
import type { DynamoParticipantRepository } from './participant.repository';

export class ParticipantService {
  constructor(private readonly repository: DynamoParticipantRepository) {}

  async list(eventId: string, includeHostDetails: boolean): Promise<EventParticipant[]> {
    const records = await this.repository.list(eventId);
    return records.flatMap((record) => {
      if (typeof record.userId !== 'string' || typeof record.joinedAt !== 'string') return [];
      return [includeHostDetails ? {
        userId: record.userId,
        ...(typeof record.displayName === 'string' ? { displayName: record.displayName } : {}),
        joinedAt: record.joinedAt,
        questionnaireStatus: record.questionnaireStatus === 'SUBMITTED' ? 'SUBMITTED' as const : 'NOT_STARTED' as const,
        ...(typeof record.questionnaireUpdatedAt === 'string' ? { questionnaireUpdatedAt: record.questionnaireUpdatedAt } : {}),
      } : {
        displayName: typeof record.displayName === 'string' ? record.displayName : 'Event participant',
      }];
    });
  }

  async getSelf(eventId: string, userId: string): Promise<{ userId: string; displayName: string }> {
    const record = await this.repository.get(eventId, userId);
    if (!record) throw new AppError(403, 'FORBIDDEN', 'Join this event before accessing participant details.');
    return { userId, displayName: typeof record.displayName === 'string' ? record.displayName : '' };
  }

  async updateSelf(eventId: string, userId: string, displayName: string): Promise<{ userId: string; displayName: string; updatedAt: string }> {
    await this.repository.updateDisplayName(eventId, userId, displayName);
    return { userId, displayName, updatedAt: new Date().toISOString() };
  }

  async remove(eventId: string, userId: string): Promise<{ userId: string; removed: true }> {
    if (!(await this.repository.get(eventId, userId))) throw new AppError(404, 'NOT_FOUND', 'Event participant not found.');
    await this.repository.remove(eventId, userId);
    return { userId, removed: true };
  }
}
