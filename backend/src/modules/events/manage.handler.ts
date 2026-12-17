import { randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { AppError, handle } from '../../shared/http';
import { isPlatformAdministrator, parseOrganizationRole, principalFromEvent } from '../auth/identity';

type EventStatus = 'draft' | 'open' | 'locked' | 'completed' | 'cancelled';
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
const orgRole = async (orgId: string, userId: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${userId}` }, ConsistentRead: true }));
  return parseOrganizationRole(result.Item?.role);
};
const eventRecord = async (eventId: string) => {
  const result = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' }, ConsistentRead: true }));
  if (!result.Item) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  return result.Item;
};
const assertManage = async (orgId: string, owner: string, userId: string, groups: string[]) => {
  if (groups.includes('PlatformAdministrator')) return;
  const role = await orgRole(orgId, userId);
  if (role !== 'organisation-administrator' && !(role === 'event-organizer' && owner === userId)) throw new AppError(403, 'FORBIDDEN', 'Only the event organizer or organisation administrator can manage this event.');
};
const dateValue = (value: unknown, field: string) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw new AppError(400, 'INVALID_REQUEST', `${field} must be a valid YYYY-MM-DD date.`);
  return value;
};

export const manageEvents = async (event: APIGatewayProxyEventV2) => {
  const principal = principalFromEvent(event); const method = event.requestContext.http.method; const { orgId, eventId } = event.pathParameters ?? {};
  if (method === 'POST' && event.rawPath?.endsWith('/join')) {
    const body = readBody(event); const invite = requiredText(body, 'inviteCode', 80);
    const invited = await dynamo.send(new GetCommand({ TableName: table(), Key: { PK: `INVITE#${invite}`, SK: 'META' }, ConsistentRead: true }));
    const inviteRecord = invited.Item;
    if (!inviteRecord || inviteRecord.expiresAt < new Date().toISOString() || inviteRecord.status !== 'active') throw new AppError(404, 'INVALID_INVITE', 'Invitation is invalid or expired.');
    const joinedEventId = String(inviteRecord.eventId); const joinedRecord = await eventRecord(joinedEventId);
    if (joinedRecord.status !== 'open' || String(joinedRecord.participationDeadline) < new Date().toISOString().slice(0, 10)) throw new AppError(409, 'EVENT_CLOSED', 'This event is no longer accepting participants.');
    await dynamo.send(new PutCommand({ TableName: table(), Item: { PK: `EVENT#${joinedEventId}`, SK: `PARTICIPANT#${principal.userId}`, userId: principal.userId, joinedAt: new Date().toISOString() }, ConditionExpression: 'attribute_not_exists(PK)' }));
    return { eventId: joinedEventId, orgId: joinedRecord.orgId, name: joinedRecord.name, joined: true };
  }
  if (method === 'POST' && event.rawPath?.endsWith('/invite')) {
    if (!eventId || !orgId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
    const rec = await eventRecord(eventId); if (rec.orgId !== orgId) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
    await assertManage(orgId, String(rec.ownerUserId), principal.userId, principal.groups);
    if (rec.status !== 'open') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only open events can issue invitations.');
    const code = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(); const expiresAt = `${rec.participationDeadline}T23:59:59.999Z`;
    await dynamo.send(new PutCommand({ TableName: table(), Item: { PK: `INVITE#${code}`, SK: 'META', eventId, orgId, status: 'active', expiresAt, createdBy: principal.userId }, ConditionExpression: 'attribute_not_exists(PK)' }));
    return { inviteCode: code, expiresAt };
  }
  if (method === 'POST' && !eventId) {
    if (!orgId) throw new AppError(400, 'INVALID_REQUEST', 'Organisation id is required.');
    const role = await orgRole(orgId, principal.userId);
    if (!isPlatformAdministrator(principal) && role !== 'organisation-administrator' && role !== 'event-organizer') throw new AppError(403, 'FORBIDDEN', 'You cannot create events in this organisation.');
    const body = readBody(event); const name = requiredText(body, 'name', 120); const description = typeof body.description === 'string' ? body.description.trim().slice(0, 3000) : '';
    const eventDate = dateValue(body.eventDate, 'eventDate'); const deadline = dateValue(body.participationDeadline, 'participationDeadline');
    const minBudget = Number(body.minBudget); const maxBudget = Number(body.maxBudget);
    if (!Number.isSafeInteger(minBudget) || !Number.isSafeInteger(maxBudget) || minBudget < 0 || maxBudget < minBudget || maxBudget > 1_000_000) throw new AppError(400, 'INVALID_REQUEST', 'Gift budget range is invalid.');
    if (deadline >= eventDate) throw new AppError(400, 'INVALID_REQUEST', 'Participation deadline must be before the event date.');
    const now = new Date().toISOString(); const id = randomUUID(); const status: EventStatus = deadline < now.slice(0, 10) ? 'locked' : 'open';
    const record = { PK: `EVENT#${id}`, SK: 'META', id, orgId, ownerUserId: principal.userId, name, description, eventDate, participationDeadline: deadline, minBudget, maxBudget, rules: typeof body.rules === 'string' ? body.rules.trim().slice(0, 3000) : '', status, createdAt: now, updatedAt: now, GSI1PK: `ORG#${orgId}`, GSI1SK: `EVENT#${eventDate}#${id}` };
    await dynamo.send(new PutCommand({ TableName: table(), Item: record, ConditionExpression: 'attribute_not_exists(PK)' }));
    return record;
  }
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const record = await eventRecord(eventId);
  if (!orgId || record.orgId !== orgId) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  await assertManage(orgId, String(record.ownerUserId), principal.userId, principal.groups);
  if (method === 'GET') {
    const participants = await dynamo.send(new QueryCommand({ TableName: table(), KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)', ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' } }));
    return { ...record, participants: participants.Items ?? [] };
  }
  if (method === 'PATCH') {
    if (record.status === 'completed' || record.status === 'cancelled') throw new AppError(409, 'INVALID_LIFECYCLE', 'Completed or cancelled events cannot be edited.');
    const body = readBody(event); const allowed = ['name', 'description', 'eventDate', 'participationDeadline', 'minBudget', 'maxBudget', 'rules', 'status'];
    const updates = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key)));
    if (Object.keys(updates).length === 0) throw new AppError(400, 'INVALID_REQUEST', 'Provide at least one editable field.');
    if (updates.name !== undefined) updates.name = requiredText(updates, 'name', 120);
    for (const key of ['eventDate', 'participationDeadline']) if (updates[key] !== undefined) updates[key] = dateValue(updates[key], key);
    const min = Number(updates.minBudget ?? record.minBudget ?? 0); const max = Number(updates.maxBudget ?? record.maxBudget ?? 0);
    if (min < 0 || max < min || !Number.isSafeInteger(min) || !Number.isSafeInteger(max)) throw new AppError(400, 'INVALID_REQUEST', 'Gift budget range is invalid.');
    if (updates.eventDate && updates.participationDeadline && String(updates.participationDeadline) >= String(updates.eventDate)) throw new AppError(400, 'INVALID_REQUEST', 'Participation deadline must be before event date.');
    const status = updates.status;
    if (status !== undefined && !['draft', 'open', 'locked', 'completed', 'cancelled'].includes(String(status))) throw new AppError(400, 'INVALID_REQUEST', 'Event status is invalid.');
    if (status === 'completed' && record.status !== 'locked') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only locked events can be completed.');
    if (status === 'open' && String(record.participationDeadline) < new Date().toISOString().slice(0, 10)) throw new AppError(409, 'INVALID_LIFECYCLE', 'Past-deadline events cannot be reopened.');
    const names: Record<string, string> = {}; const values: Record<string, unknown> = { ':updated': new Date().toISOString() }; const parts = ['updatedAt = :updated'];
    for (const [index, [key, value]] of Object.entries(updates).entries()) { names[`#k${index}`] = key; values[`:v${index}`] = value; parts.push(`#k${index} = :v${index}`); }
    await dynamo.send(new UpdateCommand({ TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' }, UpdateExpression: `SET ${parts.join(', ')}`, ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
    return { ...record, ...updates, updatedAt: values[':updated'] };
  }
  if (method === 'DELETE') {
    if (record.status !== 'draft' && record.status !== 'cancelled') throw new AppError(409, 'INVALID_LIFECYCLE', 'Only draft or cancelled events can be deleted.');
    await dynamo.send(new DeleteCommand({ TableName: table(), Key: { PK: `EVENT#${eventId}`, SK: 'META' }, ConditionExpression: 'ownerUserId = :owner', ExpressionAttributeValues: { ':owner': principal.userId } }));
    return { id: eventId, deleted: true };
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};
export const handler = handle(manageEvents);
