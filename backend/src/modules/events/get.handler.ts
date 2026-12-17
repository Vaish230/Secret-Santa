import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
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
  startsAt?: string;
  endsAt?: string;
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
  const participant = membership?.role === 'participant'
    ? Boolean((await dynamo.send(new GetCommand({
        TableName: tableName,
        Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` },
        ConsistentRead: true,
      }))).Item)
    : false;

  assertEventRead(principal, membership, record, participant, orgId);
  return {
    id: eventId,
    orgId: record.orgId,
    name: record.name ?? 'Secret Santa Event',
    ...(record.description ? { description: record.description } : {}),
    ...(record.status ? { status: record.status } : {}),
    ...(record.startsAt ? { startsAt: record.startsAt } : {}),
    ...(record.endsAt ? { endsAt: record.endsAt } : {}),
  };
};

export const handler = handle(getEvent);
