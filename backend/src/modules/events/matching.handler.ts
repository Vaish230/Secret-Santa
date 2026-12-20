import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { assertEventScope, getEventRecord, mainTable, requireEventManager, requireEventParticipant, vaultTable } from './event-access';
import { DynamoMatchingRepository } from './matching.repository';
import { MatchingService } from './matching.service';
import { DynamoParticipantRepository } from './participant.repository';
import { DynamoQuestionnaireRepository } from './questionnaire.repository';
import { QuestionnaireService } from './questionnaire.service';

const createRestrictionSchema = z.object({
  giverUserId: z.string().trim().min(1).max(128),
  excludedUserId: z.string().trim().min(1).max(128),
  mutual: z.boolean().optional(),
}).strict();
const hostRematchSchema = z.object({ confirmReplaceExistingDraw: z.literal(true) }).strict();

export const handleMatching = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId, giverUserId, excludedUserId } = event.pathParameters ?? {};
  if (!eventId) {
    throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  }

  const method = event.requestContext.http.method;
  const path = event.rawPath ?? '';
  const record = await getEventRecord(eventId);
  assertEventScope(orgId, record);

  const main = mainTable();
  const vault = vaultTable();
  const participantRepository = new DynamoParticipantRepository(main);
  if (!record.activeDrawId && typeof record.ownerUserId === 'string' && principal.userId === record.ownerUserId) {
    await participantRepository.ensureHostParticipant(eventId, record.ownerUserId);
  }
  const service = new MatchingService(
    new DynamoMatchingRepository(main, vault),
    participantRepository,
    undefined,
    new QuestionnaireService(new DynamoQuestionnaireRepository(main, vault)),
  );

  // Restrictions (manager-only)
  if (path.endsWith('/restrictions') && method === 'GET') {
    await requireEventManager(orgId, record, principal);
    return { restrictions: await service.listRestrictions(eventId) };
  }
  if (path.endsWith('/restrictions') && method === 'POST') {
    await requireEventManager(orgId, record, principal);
    const body = parseJsonBody(event, createRestrictionSchema);
    return { restrictions: await service.addRestriction(eventId, record, body, principal.userId) };
  }
  if (method === 'DELETE' && giverUserId && excludedUserId && path.includes('/restrictions/')) {
    await requireEventManager(orgId, record, principal);
    return service.removeRestriction(eventId, record, giverUserId, excludedUserId);
  }

  // Matching status & generation (manager-only; never returns pairings)
  if (path.endsWith('/matching') && method === 'GET') {
    await requireEventManager(orgId, record, principal);
    return service.getStatus(eventId, record);
  }
  if (path.endsWith('/matching/generate') && method === 'POST') {
    await requireEventManager(orgId, record, principal);
    return service.generateMatching(eventId, record);
  }
  if (path.endsWith('/matching/host-inclusion-rematch') && method === 'POST') {
    await requireEventManager(orgId, record, principal);
    parseJsonBody(event, hostRematchSchema);
    return service.includeHostAndRematch(eventId, record);
  }

  // Private participant assignment reveal (strictly JWT sub; never returns email or internal IDs)
  if (path.endsWith('/assignment/me') && method === 'GET') {
    await requireEventParticipant(eventId, principal);
    const hasActiveDraw = typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0;
    if (!hasActiveDraw) return service.getMyAssignment(eventId, record, principal.userId);
    const legacyAlreadyRevealed = hasActiveDraw && record.revealState === undefined;
    if (record.revealState !== 'revealed' && record.revealState !== 'completed' && !legacyAlreadyRevealed) {
      throw new AppError(403, 'REVEAL_NOT_STARTED', 'The Host has not started Reveal Party for this event yet.');
    }
    return service.getMyAssignment(eventId, record, principal.userId);
  }

  throw new AppError(404, 'NOT_FOUND', 'Matching route not found.');
};

export const handler = handle(handleMatching);
