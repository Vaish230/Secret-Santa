import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, canManageEvent, getEventRecord, mainTable, requireEventManager, requireEventParticipant, vaultTable } from './event-access';
import { DynamoParticipantRepository } from './participant.repository';
import { ParticipantService } from './participant.service';

const updateParticipantSchema = z.object({ displayName: z.string().trim().min(1).max(100) }).strict();

export const handleParticipants = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId, userId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);
  const method = event.requestContext.http.method;
  const service = new ParticipantService(new DynamoParticipantRepository(mainTable(), method === 'DELETE' ? vaultTable() : undefined));

  if (method === 'GET' && !userId) {
    const hostView = await canManageEvent(orgId, record, principal);
    if (!hostView) await requireEventParticipant(eventId, principal);
    return { participants: await service.list(eventId, hostView, typeof record.ownerUserId === 'string' ? record.ownerUserId : undefined) };
  }

  if ((method === 'GET' || method === 'PATCH') && userId === 'me') {
    if (method === 'GET') return service.getSelf(eventId, principal.userId);
    await requireEventParticipant(eventId, principal);
    const body = parseJsonBody(event, updateParticipantSchema);
    return service.updateSelf(eventId, principal.userId, body.displayName);
  }

  if (method === 'DELETE' && userId) {
    await requireEventManager(orgId, record, principal);
    if (userId === record.ownerUserId) throw new AppError(409, 'HOST_PARTICIPANT_REQUIRED', 'The event Host must remain a participant.');
    if (typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0) {
      throw new AppError(409, 'EVENT_MATCHED', 'Participants cannot be removed after Secret Santa matching has been generated.');
    }
    return service.remove(eventId, userId);
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};

export const handler = handle(handleParticipants);
