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

interface EventRecord extends EventAccessRecord {
  name?: string;
  description?: string;
  status?: string;
  eventDate?: string;
  participationDeadline?: string;
  minBudget?: number;
  maxBudget?: number;
  createdAt?: string;
}

export const getEvent = async (event: APIGatewayProxyEventV2) => {
  const { orgId, eventId } = event.pathParameters ?? {};
  if (!orgId || !eventId) throw new AppError(400, 'INVALID_REQUEST', 'Organisation and event ids are required.');
  const principal = principalFromEvent(event);
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'Event data is not configured.');

  let membership: OrganizationMembership | undefined;
  if (!isPlatformAdministrator(principal)) {
    const memberResult = await dynamo.send(new GetCommand({
      TableName: tableName,
      Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${principal.userId}` },
      ConsistentRead: true,
    }));
    const role = parseOrganizationRole(memberResult.Item?.role);
    if (role) membership = { userId: principal.userId, orgId, role };
    if (!membership) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this event.');
  }

  const eventResult = await dynamo.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    ConsistentRead: true,
  }));
  if (!eventResult.Item) throw new AppError(404, 'NOT_FOUND', 'The event was not found.');

  const record = eventResult.Item as EventRecord;
  if (typeof record.orgId !== 'string' || typeof record.ownerUserId !== 'string') {
    throw new AppError(404, 'NOT_FOUND', 'The event was not found.');
  }
  const participant = Boolean((await dynamo.send(new GetCommand({
        TableName: tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` },
        ConsistentRead: true,
      }))).Item);

  assertEventRead(principal, membership, record, participant, orgId);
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
  const canManage = isPlatformAdministrator(principal) || membership?.role === 'organisation-administrator' ||
    (membership?.role === 'event-organizer' && record.ownerUserId === principal.userId);
  return {
    id: eventId,
    orgId: record.orgId,
    name: record.name ?? 'Secret Santa Event',
    ...(record.description ? { description: record.description } : {}),
    status: record.status as EventSummary['status'],
    eventDate: record.eventDate,
    participationDeadline: record.participationDeadline,
    minBudget: record.minBudget,
    maxBudget: record.maxBudget,
    participantCount,
    createdAt: record.createdAt,
    canManage,
    isParticipant: participant,
  } satisfies EventSummary;
};

export const handler = handle(getEvent);
