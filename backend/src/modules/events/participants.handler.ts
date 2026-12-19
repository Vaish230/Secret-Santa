import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { canManageEvent, getEventRecord, mainTable, requireEventManager, requireEventParticipant, vaultTable } from './event-access';
import { DynamoParticipantRepository } from './participant.repository';
import { ParticipantService } from './participant.service';

const updateParticipantSchema = z.object({ displayName: z.string().trim().min(1).max(100) }).strict();

export const handleParticipants = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId, userId } = event.pathParameters ?? {};
  if (!orgId || !eventId) throw new AppError(400, 'INVALID_REQUEST', 'Organisation and event ids are required.');
  const record = await getEventRecord(eventId);
  const method = event.requestContext.http.method;
  const service = new ParticipantService(new DynamoParticipantRepository(mainTable(), method === 'DELETE' ? vaultTable() : undefined));

  if (method === 'GET' && !userId) {
    const hostView = await canManageEvent(orgId, record, principal);
    if (!hostView) await requireEventParticipant(eventId, principal);
    return { participants: await service.list(eventId, hostView) };
  }

  if ((method === 'GET' || method === 'PATCH') && userId === 'me') {
    if (record.orgId !== orgId) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    if (method === 'GET') return service.getSelf(eventId, principal.userId);
    await requireEventParticipant(eventId, principal);
    const body = parseJsonBody(event, updateParticipantSchema);
    return service.updateSelf(eventId, principal.userId, body.displayName);
  }

  if (method === 'DELETE' && userId) {
    await requireEventManager(orgId, record, principal);
    return service.remove(eventId, userId);
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};

export const handler = handle(handleParticipants);
