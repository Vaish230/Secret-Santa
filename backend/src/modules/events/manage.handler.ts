import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { EventSummary, EventStatus as SharedEventStatus } from '@sss/shared';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { AppError, handle } from '../../shared/http';
import { isPlatformAdministrator, parseOrganizationRole, principalFromEvent } from '../auth/identity';
import { DynamoParticipantRepository } from './participant.repository';

type EventStatus = SharedEventStatus;
const readBody = (event: APIGatewayProxyEventV2) => {
  try { return JSON.parse(event.body ?? '{}') as Record<string, unknown>; }
  catch { throw new AppError(400, 'INVALID_REQUEST', 'Request body must be valid JSON.'); }
};
const requiredText = (body: Record<string, unknown>, key: string, max = 500) => {
  const value = body[key];
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AppError(400, 'INVALID_REQUEST', `${key} is required and must be under ${max} characters.`);
  return value.trim();
};
const table = () => {
  const name = loadEnv().MAIN_TABLE_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Event storage is not configured.');
  return name;
};
const privateTable = () => {
  const name = loadEnv().VAULT_TABLE_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Private questionnaire storage is not configured.');
  return name;
};
const orgRole = async (orgId: string, userId: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${userId}` }, ConsistentRead: true }));
  return parseOrganizationRole(result.Item?.role);
};
const eventRecord = async (eventId: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' }, ConsistentRead: true }));
  if (!result.Item) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  return result.Item;
};
const assertManage = async (orgId: string | undefined, owner: string, userId: string, groups: string[]) => {
  if (groups.includes('PlatformAdministrator')) return;
  if (!orgId) {
    if (owner !== userId) throw new AppError(403, 'FORBIDDEN', 'Only the event Host can manage this event.');
    return;
  }
  const role = await orgRole(orgId, userId);
  if (role !== 'organisation-administrator' && !(role === 'event-organizer' && owner === userId)) throw new AppError(403, 'FORBIDDEN', 'Only the event organizer or organisation administrator can manage this event.');
};
const dateValue = (value: unknown, field: string) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new AppError(400, 'INVALID_REQUEST', `${field} must be a valid YYYY-MM-DD date.`);
  return value;
};
const countParticipants = async (eventId: string) => {
  let count = 0;
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: table(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
      Select: 'COUNT',
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    }));
    count += result.Count ?? 0;
    exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);
  return count;
};

const listOrganizationEvents = async (orgId: string, principal: ReturnType<typeof principalFromEvent>): Promise<EventSummary[]> => {
  const platformAdmin = isPlatformAdministrator(principal);
  const role = platformAdmin ? undefined : await orgRole(orgId, principal.userId);
  if (!platformAdmin && !role) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this organisation.');

  const records: Record<string, unknown>[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: table(),
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `ORG#${orgId}`, ':prefix': 'EVENT#' },
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    }));
    records.push(...(result.Items ?? []));
    exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);

  const visible = records.filter((record) => {
    if (record.orgId !== orgId || typeof record.id !== 'string' || typeof record.ownerUserId !== 'string') return false;
    if (platformAdmin || role === 'organisation-administrator') return true;
    if (role === 'event-organizer') return true;
    return role === 'participant';
  });

  const summaries = await Promise.all(visible.map(async (record) => {
    if (record.ownerUserId === principal.userId && !record.activeDrawId) {
      await new DynamoParticipantRepository(table()).ensureHostParticipant(String(record.id), principal.userId);
    }
    const participant = await dynamo.send(new GetCommand({
        TableName: table(),
        Key: { PK: `EVENT#${String(record.id)}`, SK: `PARTICIPANT#${principal.userId}` },
        ConsistentRead: true,
      }));
    if (role === 'participant' && !platformAdmin && !participant.Item) return undefined;
    if (role === 'event-organizer' && !platformAdmin && record.ownerUserId !== principal.userId && !participant.Item) return undefined;
    const participantCount = await countParticipants(String(record.id));
    if (
      typeof record.id !== 'string' || typeof record.name !== 'string' || typeof record.eventDate !== 'string' ||
      typeof record.participationDeadline !== 'string' || typeof record.createdAt !== 'string' ||
      typeof record.minBudget !== 'number' || typeof record.maxBudget !== 'number' ||
      !['draft', 'open', 'locked', 'completed', 'cancelled'].includes(String(record.status))
    ) return undefined;
    const canManage = platformAdmin || role === 'organisation-administrator' ||
      (role === 'event-organizer' && record.ownerUserId === principal.userId);
    const hostProfile = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `USER#${String(record.ownerUserId)}`, SK: 'PROFILE' }, ConsistentRead: true }));
    const hostParticipant = await new DynamoParticipantRepository(table()).get(String(record.id), String(record.ownerUserId));
    const hostDisplayName = typeof hostParticipant?.displayName === 'string' && hostParticipant.displayName.trim()
      ? hostParticipant.displayName.trim()
      : typeof hostProfile.Item?.name === 'string' && hostProfile.Item.name.trim() ? hostProfile.Item.name.trim() : 'Event Host';
    return {
      id: record.id,
      orgId,
      name: record.name,
      currency: typeof record.currency === 'string' ? record.currency : 'INR',
      hostDisplayName,
      ...(typeof record.description === 'string' && record.description ? { description: record.description } : {}),
      eventDate: record.eventDate,
      participationDeadline: record.participationDeadline,
      minBudget: record.minBudget,
      maxBudget: record.maxBudget,
      status: record.status as EventStatus,
      participantCount,
      createdAt: record.createdAt,
      canManage,
      isEventHost: record.ownerUserId === principal.userId,
      isParticipant: Boolean(participant.Item),
      hasAssignments: typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0,
      revealState: resolveRevealState(record),
    } satisfies EventSummary;
  }));
  return summaries.filter((summary): summary is NonNullable<typeof summary> => Boolean(summary));
};

const listPersonalEvents = async (principal: ReturnType<typeof principalFromEvent>): Promise<EventSummary[]> => {
  const participantRows: Array<Record<string, unknown>> = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await dynamo.send(new QueryCommand({
      TableName: table(), IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `USER#${principal.userId}`, ':prefix': 'EVENT#' },
      ConsistentRead: false,
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    }));
    participantRows.push(...(result.Items ?? []));
    exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);

  const eventIds = [...new Set(participantRows.flatMap((item) => typeof item.eventId === 'string' ? [item.eventId] : []))];
  const summaries = await Promise.all(eventIds.map(async (id) => {
    const event = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `EVENT#${id}`, SK: 'META' }, ConsistentRead: true }));
    const record = event.Item;
    if (!record || typeof record.orgId === 'string' || typeof record.ownerUserId !== 'string' || typeof record.name !== 'string' ||
      typeof record.eventDate !== 'string' || typeof record.participationDeadline !== 'string' || typeof record.createdAt !== 'string' ||
      typeof record.minBudget !== 'number' || typeof record.maxBudget !== 'number' ||
      !['draft', 'open', 'locked', 'completed', 'cancelled'].includes(String(record.status))) return undefined;
    const [participantCount, hostProfile, hostParticipant] = await Promise.all([
      countParticipants(id),
      dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `USER#${String(record.ownerUserId)}`, SK: 'PROFILE' }, ConsistentRead: true })),
      new DynamoParticipantRepository(table()).get(id, String(record.ownerUserId)),
    ]);
    const hostDisplayName = typeof hostParticipant?.displayName === 'string' && hostParticipant.displayName.trim()
      ? hostParticipant.displayName.trim()
      : typeof hostProfile.Item?.name === 'string' && hostProfile.Item.name.trim() ? hostProfile.Item.name.trim() : 'Event Host';
    return {
      id, name: record.name, hostDisplayName,
      ...(typeof record.description === 'string' && record.description ? { description: record.description } : {}),
      eventDate: record.eventDate, participationDeadline: record.participationDeadline,
      minBudget: record.minBudget, maxBudget: record.maxBudget,
      currency: typeof record.currency === 'string' ? record.currency : 'INR',
      status: record.status as EventStatus, participantCount, createdAt: record.createdAt,
      canManage: record.ownerUserId === principal.userId,
      isEventHost: record.ownerUserId === principal.userId,
      isParticipant: participantRows.some((item) => item.eventId === id && item.userId === principal.userId),
      hasAssignments: typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0,
      revealState: resolveRevealState(record),
    } satisfies EventSummary;
  }));
  return summaries.filter((summary): summary is NonNullable<typeof summary> => Boolean(summary));
};

const resolveRevealState = (record: Record<string, unknown>): 'not_started' | 'revealed' | 'completed' => {
  if (record.revealState === 'revealed' || record.revealState === 'completed') return record.revealState;
  if (record.revealState === undefined && typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0) return 'revealed';
  return 'not_started';
};

const manageReveal = async (eventId: string, action: 'start' | 'complete', principal: ReturnType<typeof principalFromEvent>) => {
  const record = await eventRecord(eventId);
  if (principal.userId !== record.ownerUserId) throw new AppError(403, 'FORBIDDEN', 'Only the event Host can manage Reveal Party.');
  const activeDrawId = typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0 ? record.activeDrawId : undefined;
  if (!activeDrawId) throw new AppError(409, 'REVEAL_REQUIRES_DRAW', 'Generate Secret Santa matches before starting Reveal Party.');
  const currentState = resolveRevealState(record);
  const nextState = action === 'start' ? 'revealed' : 'completed';
  if (action === 'start' && currentState !== 'not_started') throw new AppError(409, 'INVALID_REVEAL_TRANSITION', 'Reveal Party can only be started once before it has been revealed.');
  if (action === 'complete' && currentState !== 'revealed') throw new AppError(409, 'INVALID_REVEAL_TRANSITION', 'Reveal Party must be started before the event can be completed.');
  const condition = action === 'start'
    ? 'activeDrawId = :draw AND revealState = :expected'
    : 'activeDrawId = :draw AND (revealState = :expected OR attribute_not_exists(revealState))';
  try {
    await dynamo.send(new UpdateCommand({
      TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: action === 'complete'
        ? 'SET revealState = :next, #status = :completed, updatedAt = :updated, #revision = if_not_exists(#revision, :zero) + :one'
        : 'SET revealState = :next, updatedAt = :updated, #revision = if_not_exists(#revision, :zero) + :one',
      ConditionExpression: condition,
      ExpressionAttributeNames: action === 'complete' ? { '#revision': 'revision', '#status': 'status' } : { '#revision': 'revision' },
      ExpressionAttributeValues: {
        ':draw': activeDrawId, ':expected': action === 'start' ? 'not_started' : 'revealed',
        ':next': nextState, ':updated': new Date().toISOString(), ':zero': 0, ':one': 1,
        ...(action === 'complete' ? { ':completed': 'completed' } : {}),
      },
    }));
  } catch (error) {
    if (error instanceof Error && error.name === 'ConditionalCheckFailedException') {
      throw new AppError(409, 'INVALID_REVEAL_TRANSITION', 'Reveal Party state changed. Refresh the event and try again.');
    }
    throw error;
  }
  return { eventId, revealState: nextState, ...(action === 'complete' ? { status: 'completed' } : {}) };
};

export const manageEvents = async (event: APIGatewayProxyEventV2) => {
  const principal = principalFromEvent(event); const method = event.requestContext.http.method; const { orgId, eventId } = event.pathParameters ?? {};
  if (method === 'GET' && !eventId) {
    return orgId ? listOrganizationEvents(orgId, principal) : listPersonalEvents(principal);
  }
  const revealAction = event.pathParameters?.action;
  if (method === 'POST' && eventId && (revealAction === 'start' || revealAction === 'complete')) {
    return manageReveal(eventId, revealAction, principal);
  }
  if (method === 'POST' && event.rawPath?.endsWith('/join')) {
    const body = readBody(event); const invite = requiredText(body, 'inviteCode', 80);
    const invited = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `INVITE#${invite}`, SK: 'META' }, ConsistentRead: true }));
    const inviteRecord = invited.Item;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!inviteRecord || typeof inviteRecord.expiresAt !== 'number' || inviteRecord.expiresAt <= nowSeconds || inviteRecord.status !== 'active') throw new AppError(404, 'INVALID_INVITE', 'Invitation is invalid or expired.');
    const joinedEventId = String(inviteRecord.eventId); const joinedRecord = await eventRecord(joinedEventId);
    if (inviteRecord.orgId !== joinedRecord.orgId) throw new AppError(404, 'INVALID_INVITE', 'Invitation is invalid or expired.');
    if (joinedRecord.status !== 'open' || String(joinedRecord.participationDeadline) < new Date().toISOString().slice(0, 10)) throw new AppError(409, 'EVENT_CLOSED', 'This event is no longer accepting participants.');
    if (typeof joinedRecord.activeDrawId === 'string' && joinedRecord.activeDrawId.length > 0) throw new AppError(409, 'EVENT_MATCHED', 'Participants cannot join after Secret Santa matching has been generated.');
    if (await new DynamoParticipantRepository(table()).get(joinedEventId, principal.userId)) {
      return { eventId: joinedEventId, orgId: joinedRecord.orgId, name: joinedRecord.name, joined: true };
    }
    const joinedAt = new Date().toISOString();
    const existingMembership = typeof joinedRecord.orgId === 'string'
      ? await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `ORG#${joinedRecord.orgId}`, SK: `MEMBER#${principal.userId}` }, ConsistentRead: true }))
      : { Item: undefined };
    const profile = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `USER#${principal.userId}`, SK: 'PROFILE' }, ConsistentRead: true }));
    const profileName = typeof profile.Item?.name === 'string' && profile.Item.name.trim()
      ? profile.Item.name.trim()
      : typeof principal.name === 'string' && principal.name.trim() ? principal.name.trim() : undefined;
    const membershipPut = typeof joinedRecord.orgId !== 'string' || existingMembership.Item ? [] : [{ Put: {
      TableName: table(),
      Item: { PK: `ORG#${String(joinedRecord.orgId)}`, SK: `MEMBER#${principal.userId}`, GSI1PK: `USER#${principal.userId}`, GSI1SK: `ORG#${String(joinedRecord.orgId)}`, entityType: 'ORG_MEMBER', orgId: String(joinedRecord.orgId), userId: principal.userId, ...(principal.email ? { email: principal.email } : {}), ...(profileName ? { name: profileName } : {}), role: 'participant', joinedAt },
      ConditionExpression: 'attribute_not_exists(PK)',
    } }];
    try {
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        { Update: { TableName: table(), Key: { PK: `EVENT#${joinedEventId}`, SK: 'META' }, UpdateExpression: 'SET #participantVersion = if_not_exists(#participantVersion, :zero) + :one', ConditionExpression: '#status = :open AND attribute_not_exists(activeDrawId)', ExpressionAttributeNames: { '#participantVersion': 'participantVersion', '#status': 'status' }, ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':open': 'open' } } },
        { Put: { TableName: table(), Item: { PK: `EVENT#${joinedEventId}`, SK: `PARTICIPANT#${principal.userId}`, GSI2PK: `USER#${principal.userId}`, GSI2SK: `EVENT#${joinedAt}#${joinedEventId}`, eventId: joinedEventId, userId: principal.userId, ...(profileName ? { displayName: profileName } : {}), joinedAt, questionnaireStatus: 'NOT_STARTED' }, ConditionExpression: 'attribute_not_exists(PK)' } },
        ...membershipPut,
      ] }));
    } catch (error) {
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
        throw new AppError(409, 'ALREADY_JOINED', 'You have already joined this event, matching has already been generated, or your membership changed.');
      }
      throw error;
    }
    return { eventId: joinedEventId, ...(typeof joinedRecord.orgId === 'string' ? { orgId: joinedRecord.orgId } : {}), name: joinedRecord.name, joined: true };
  }
  if (method === 'POST' && event.rawPath?.endsWith('/invite')) {
    if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
    const rec = await eventRecord(eventId);
    if (typeof rec.orgId === 'string' ? rec.orgId !== orgId : Boolean(orgId)) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    await assertManage(orgId, String(rec.ownerUserId), principal.userId, principal.groups);
    if (rec.status !== 'open') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only open events can issue invitations.');
    if (typeof rec.activeDrawId === 'string' && rec.activeDrawId.length > 0) throw new AppError(409, 'EVENT_MATCHED', 'Invitations cannot be issued after Secret Santa matching has been generated.');
    const code = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(); const expiresAt = Math.floor(Date.parse(`${rec.participationDeadline}T23:59:59.999Z`) / 1000);
    await dynamo.send(new PutCommand({ TableName: table(), Item: { PK: `INVITE#${code}`, SK: 'META', eventId, ...(typeof rec.orgId === 'string' ? { orgId: rec.orgId } : {}), status: 'active', expiresAt, createdBy: principal.userId }, ConditionExpression: 'attribute_not_exists(PK)' }));
    return { inviteCode: code, expiresAt };
  }
  if (method === 'POST' && !eventId) {
    if (orgId) {
      const role = await orgRole(orgId, principal.userId);
      if (!isPlatformAdministrator(principal) && role !== 'organisation-administrator' && role !== 'event-organizer') throw new AppError(403, 'FORBIDDEN', 'You cannot create events in this organisation.');
    }
    const body = readBody(event); const name = requiredText(body, 'name', 120); const description = typeof body.description === 'string' ? body.description.trim().slice(0, 3000) : '';
    const eventDate = dateValue(body.eventDate, 'eventDate'); const deadline = dateValue(body.participationDeadline, 'participationDeadline');
    const minBudget = Number(body.minBudget); const maxBudget = Number(body.maxBudget);
    if (!Number.isSafeInteger(minBudget) || !Number.isSafeInteger(maxBudget) || minBudget < 0 || maxBudget < minBudget || maxBudget > 1_000_000) throw new AppError(400, 'INVALID_REQUEST', 'Gift budget range is invalid.');
    if (deadline >= eventDate) throw new AppError(400, 'INVALID_REQUEST', 'Participation deadline must be before the event date.');
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'INR';
    if (!/^[A-Z]{3}$/.test(currency)) throw new AppError(400, 'INVALID_REQUEST', 'Currency must be a three-letter currency code.');
    const now = new Date().toISOString(); const id = randomUUID(); const status: EventStatus = deadline < now.slice(0, 10) ? 'locked' : 'open';
    const profile = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `USER#${principal.userId}`, SK: 'PROFILE' }, ConsistentRead: true }));
    const hostName = typeof profile.Item?.name === 'string' && profile.Item.name.trim()
      ? profile.Item.name.trim()
      : typeof principal.name === 'string' && principal.name.trim() ? principal.name.trim() : undefined;
    const record = { PK: `EVENT#${id}`, SK: 'META', id, ...(orgId ? { orgId, GSI1PK: `ORG#${orgId}`, GSI1SK: `EVENT#${eventDate}#${id}` } : {}), ownerUserId: principal.userId, name, description, eventDate, participationDeadline: deadline, minBudget, maxBudget, currency, rules: typeof body.rules === 'string' ? body.rules.trim().slice(0, 3000) : '', status, revealState: 'not_started', revision: 0, participantVersion: 1, createdAt: now, updatedAt: now };
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Put: { TableName: table(), Item: record, ConditionExpression: 'attribute_not_exists(PK)' } },
      { Put: { TableName: table(), Item: {
        PK: `EVENT#${id}`, SK: `PARTICIPANT#${principal.userId}`, entityType: 'EVENT_PARTICIPANT',
        GSI2PK: `USER#${principal.userId}`, GSI2SK: `EVENT#${now}#${id}`, eventId: id,
        userId: principal.userId, ...(hostName ? { displayName: hostName } : {}), joinedAt: now, questionnaireStatus: 'NOT_STARTED',
      }, ConditionExpression: 'attribute_not_exists(PK)' } },
    ] }));
    return record;
  }
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await eventRecord(eventId);
  if (typeof record.orgId === 'string' ? record.orgId !== orgId : Boolean(orgId)) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  await assertManage(orgId, String(record.ownerUserId), principal.userId, principal.groups);
  if (method === 'GET') {
    if (record.ownerUserId === principal.userId && !record.activeDrawId) {
      await new DynamoParticipantRepository(table()).ensureHostParticipant(eventId, principal.userId);
    }
    const participants = await dynamo.send(new QueryCommand({ TableName: table(), KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)', ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' } }));
    const { activeDrawId, drawAttemptId, drawLeaseExpiresAt, ...safeRecord } = record;
    void drawAttemptId;
    void drawLeaseExpiresAt;
    return {
      ...safeRecord,
      revealState: resolveRevealState(record),
      hasAssignments: typeof activeDrawId === 'string' && activeDrawId.length > 0,
      participants: participants.Items ?? [],
    };
  }
  if (method === 'PATCH') {
    if (record.status === 'completed' || record.status === 'cancelled') throw new AppError(409, 'INVALID_LIFECYCLE', 'Completed or cancelled events cannot be edited.');
    const body = readBody(event); const allowed = ['name', 'description', 'eventDate', 'participationDeadline', 'minBudget', 'maxBudget', 'rules', 'status'];
    const updates = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key)));
    if (Object.keys(updates).length === 0) throw new AppError(400, 'INVALID_REQUEST', 'Provide at least one editable field.');
    if (updates.name !== undefined) updates.name = requiredText(updates, 'name', 120);
    for (const key of ['description', 'rules']) {
      if (updates[key] !== undefined) {
        if (typeof updates[key] !== 'string' || updates[key].length > 3000) throw new AppError(400, 'INVALID_REQUEST', `${key} must be a string of at most 3000 characters.`);
        updates[key] = updates[key].trim();
      }
    }
    for (const key of ['eventDate', 'participationDeadline']) if (updates[key] !== undefined) updates[key] = dateValue(updates[key], key);
    const min = Number(updates.minBudget ?? record.minBudget ?? 0); const max = Number(updates.maxBudget ?? record.maxBudget ?? 0);
    if (min < 0 || max < min || max > 1_000_000 || !Number.isSafeInteger(min) || !Number.isSafeInteger(max)) throw new AppError(400, 'INVALID_REQUEST', 'Gift budget range is invalid.');
    const resultingEventDate = String(updates.eventDate ?? record.eventDate ?? '');
    const resultingDeadline = String(updates.participationDeadline ?? record.participationDeadline ?? '');
    if (resultingDeadline && resultingEventDate && resultingDeadline >= resultingEventDate) throw new AppError(400, 'INVALID_REQUEST', 'Participation deadline must be before event date.');
    const status = updates.status;
    if (status !== undefined && !['draft', 'open', 'locked', 'completed', 'cancelled'].includes(String(status))) throw new AppError(400, 'INVALID_REQUEST', 'Event status is invalid.');
    if (status === 'completed' && record.status !== 'locked') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only locked events can be completed.');
    if (status === 'open' && resultingDeadline < new Date().toISOString().slice(0, 10)) throw new AppError(409, 'INVALID_LIFECYCLE', 'Past-deadline events cannot be reopened.');
    if (status === 'open' && record.status !== 'open' && typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0) throw new AppError(409, 'EVENT_MATCHED', 'A matched event cannot be reopened for participant changes. Existing assignments remain active.');
    const names: Record<string, string> = { '#revision': 'revision' }; const values: Record<string, unknown> = { ':updated': new Date().toISOString(), ':zero': 0, ':one': 1 }; const parts = ['updatedAt = :updated', '#revision = if_not_exists(#revision, :zero) + :one'];
    for (const [index, [key, value]] of Object.entries(updates).entries()) { names[`#k${index}`] = key; values[`:v${index}`] = value; parts.push(`#k${index} = :v${index}`); }
    if (updates.eventDate !== undefined) {
      names['#eventIndexSort'] = 'GSI1SK';
      values[':eventIndexSort'] = `EVENT#${String(updates.eventDate)}#${eventId}`;
      parts.push('#eventIndexSort = :eventIndexSort');
    }
    await dynamo.send(new UpdateCommand({ TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' }, UpdateExpression: `SET ${parts.join(', ')}`, ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
    return { ...record, ...updates, updatedAt: values[':updated'] };
  }
  if (method === 'DELETE') {
    if (record.status !== 'draft' && record.status !== 'cancelled') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only draft or cancelled events can be deleted.');
    if (typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0) {
      throw new AppError(409, 'EVENT_HAS_DEPENDENT_DATA', 'This event has generated Secret Santa assignments and cannot be deleted.');
    }
    const nowMs = Date.now();
    if (record.drawInProgress === true && typeof record.drawLeaseExpiresAt === 'number' && record.drawLeaseExpiresAt >= nowMs) {
      throw new AppError(409, 'MATCHING_IN_PROGRESS', 'Secret Santa matching generation is currently in progress. Wait for it to finish before deleting.');
    }
    const [participants, privateResponses] = await Promise.all([
      dynamo.send(new QueryCommand({
        TableName: table(),
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
        Limit: 1,
        ConsistentRead: true,
      })),
      dynamo.send(new QueryCommand({
        TableName: privateTable(),
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PRIVATE#' },
        Limit: 1,
        ConsistentRead: true,
      })),
    ]);
    const hasPrivateResponses = (privateResponses.Count ?? privateResponses.Items?.length ?? 0) > 0;
    if ((participants.Items?.length ?? 0) > 0 || hasPrivateResponses) {
      throw new AppError(409, 'EVENT_HAS_DEPENDENT_DATA', 'This event has participants or private questionnaire responses and cannot be deleted.');
    }
    const deleteNames: Record<string, string> = { '#status': 'status', '#revision': 'revision', '#participantVersion': 'participantVersion', '#exclusionVersion': 'exclusionVersion' };
    const deleteValues: Record<string, unknown> = { ':owner': String(record.ownerUserId), ':status': record.status, ':false': false, ':now': nowMs };
    const deleteConditions = [
      'ownerUserId = :owner',
      '#status = :status',
      'attribute_not_exists(activeDrawId)',
      '(attribute_not_exists(drawInProgress) OR drawInProgress = :false OR drawLeaseExpiresAt < :now)',
    ];
    for (const [field, placeholder] of [['revision', ':revision'], ['participantVersion', ':participantVersion'], ['exclusionVersion', ':exclusionVersion']] as const) {
      if (record[field] === undefined) deleteConditions.push(`attribute_not_exists(#${field})`);
      else {
        deleteConditions.push(`#${field} = ${placeholder}`);
        deleteValues[placeholder] = record[field];
      }
    }
    try {
      await dynamo.send(new DeleteCommand({
        TableName: table(),
        Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        ConditionExpression: deleteConditions.join(' AND '),
        ExpressionAttributeNames: deleteNames,
        ExpressionAttributeValues: deleteValues,
      }));
    } catch (error) {
      if (error instanceof Error && (error.name === 'ConditionalCheckFailedException' || error.name === 'TransactionCanceledException')) {
        throw new AppError(409, 'EVENT_CHANGED', 'The event changed while deletion was in progress. Refresh the event and try again.');
      }
      throw error;
    }
    // Best-effort cleanup of related exclusions in Main. Inactive unactivated ASSIGNMENT# rows in Vault
    // are intentionally left orphaned and remain unreachable without activeDrawId.
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const exclusions = await dynamo.send(new QueryCommand({
        TableName: table(),
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'EXCLUSION#' },
        ConsistentRead: true,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      for (const item of exclusions?.Items ?? []) {
        if (typeof item.PK === 'string' && typeof item.SK === 'string') {
          await dynamo.send(new DeleteCommand({
            TableName: table(),
            Key: { PK: item.PK, SK: item.SK },
          }));
        }
      }
      exclusiveStartKey = exclusions?.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);
    return { id: eventId, deleted: true };
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};
export const handler = handle(manageEvents);
