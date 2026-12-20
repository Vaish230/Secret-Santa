import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { EventSummary } from '@sss/shared';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { AppError, handle } from '../../shared/http';
import {
  assertEventRead,
  isPlatformAdministrator,
  parseOrganizationRole,
  principalFromEvent,
  type EventAccessRecord,
  type OrganizationMembership,
} from '../auth/identity';
import { DynamoParticipantRepository } from './participant.repository';
import { assertEventScope } from './event-access';

interface EventRecord extends EventAccessRecord {
  name?: string;
  description?: string;
  status?: string;
  eventDate?: string;
  participationDeadline?: string;
  minBudget?: number;
  maxBudget?: number;
  currency?: string;
  createdAt?: string;
  activeDrawId?: string;
  revealState?: string;
}

export const getEvent = async (event: APIGatewayProxyEventV2) => {
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!eventId) throw new AppError(400, 'INVALID_REQUEST', 'Event id is required.');
  const principal = principalFromEvent(event);
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'Event data is not configured.');

  const eventResult = await dynamo.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    ConsistentRead: true,
  }));
  if (!eventResult.Item) throw new AppError(404, 'NOT_FOUND', 'The event was not found.');

  const record = eventResult.Item as EventRecord;
  if (typeof record.ownerUserId !== 'string') {
    throw new AppError(404, 'NOT_FOUND', 'The event was not found.');
  }
  assertEventScope(orgId, record as unknown as Record<string, unknown>);
  let membership: OrganizationMembership | undefined;
  if (typeof record.orgId === 'string' && !isPlatformAdministrator(principal)) {
    const memberResult = await dynamo.send(new GetCommand({
      TableName: tableName,
      Key: { PK: `ORG#${record.orgId}`, SK: `MEMBER#${principal.userId}` },
      ConsistentRead: true,
    }));
    const role = parseOrganizationRole(memberResult.Item?.role);
    if (role) membership = { userId: principal.userId, orgId: record.orgId, role };
    if (!membership) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this event.');
  }
  const participantRepository = new DynamoParticipantRepository(tableName);
  if (record.ownerUserId === principal.userId && !record.activeDrawId) {
    await participantRepository.ensureHostParticipant(eventId, record.ownerUserId);
  }
  const participant = Boolean((await dynamo.send(new GetCommand({
        TableName: tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` },
        ConsistentRead: true,
      }))).Item);

  if (typeof record.orgId === 'string') {
    assertEventRead(principal, membership, record, participant, record.orgId);
  } else if (!participant && !isPlatformAdministrator(principal)) {
    throw new AppError(403, 'FORBIDDEN', 'Join this event before accessing it.');
  }
  if (
    typeof record.eventDate !== 'string' || typeof record.participationDeadline !== 'string' ||
    typeof record.minBudget !== 'number' || typeof record.maxBudget !== 'number' ||
    typeof record.createdAt !== 'string' ||
    !['draft', 'open', 'locked', 'completed', 'cancelled'].includes(String(record.status))
  ) throw new AppError(409, 'EVENT_INCOMPLETE', 'Event details are incomplete and cannot be displayed.');
  let participantCount = 0;
  let exclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const count = await dynamo.send(new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
      ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
      Select: 'COUNT',
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    }));
    participantCount += count.Count ?? 0;
    exclusiveStartKey = count.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (exclusiveStartKey);
  const canManage = isPlatformAdministrator(principal) || (typeof record.orgId !== 'string'
    ? record.ownerUserId === principal.userId
    : membership?.role === 'organisation-administrator' || (membership?.role === 'event-organizer' && record.ownerUserId === principal.userId));
  const hostParticipant = await participantRepository.get(eventId, record.ownerUserId);
  const hostProfile = await dynamo.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${record.ownerUserId}`, SK: 'PROFILE' }, ConsistentRead: true }));
  const hostName = typeof hostParticipant?.displayName === 'string' && hostParticipant.displayName.trim()
    ? hostParticipant.displayName.trim()
    : typeof hostProfile.Item?.name === 'string' && hostProfile.Item.name.trim() ? hostProfile.Item.name.trim() : 'Event Host';
  return {
    id: eventId,
    ...(record.orgId ? { orgId: record.orgId } : {}),
    name: record.name ?? 'Secret Santa Event',
    hostDisplayName: hostName,
    ...(record.description ? { description: record.description } : {}),
    status: record.status as EventSummary['status'],
    eventDate: record.eventDate,
    participationDeadline: record.participationDeadline,
    minBudget: record.minBudget,
    maxBudget: record.maxBudget,
    currency: typeof record.currency === 'string' ? record.currency : 'INR',
    participantCount,
    createdAt: record.createdAt,
    canManage,
    isEventHost: record.ownerUserId === principal.userId,
    isParticipant: participant,
    hasAssignments: typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0,
    revealState: record.revealState === 'revealed' || record.revealState === 'completed'
      ? record.revealState
      : typeof record.activeDrawId === 'string' && record.activeDrawId.length > 0 && record.revealState === undefined
        ? 'revealed'
        : 'not_started',
  } satisfies EventSummary;
};

export const handler = handle(getEvent);
