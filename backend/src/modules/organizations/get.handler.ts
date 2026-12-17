import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { AppError, handle } from '../../shared/http';
import { assertOrganizationRead, isPlatformAdministrator, parseOrganizationRole, principalFromEvent, type OrganizationMembership } from '../auth/identity';

interface OrganizationRecord {
  orgId?: string;
  name?: string;
  description?: string;
  createdAt?: string;
  status?: string;
}

export const getOrganization = async (event: APIGatewayProxyEventV2) => {
  const orgId = event.pathParameters?.orgId;
  if (!orgId) throw new AppError(400, 'INVALID_REQUEST', 'An organisation id is required.');
  const principal = principalFromEvent(event);
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'Organisation data is not configured.');

  let membership: OrganizationMembership | undefined;
  if (!isPlatformAdministrator(principal)) {
    const membershipResult = await dynamo.send(new GetCommand({
      TableName: tableName,
      Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${principal.userId}` },
      ConsistentRead: true,
    }));
    const item = membershipResult.Item;
    const role = parseOrganizationRole(item?.role);
    if (role) {
      membership = { userId: principal.userId, orgId, role };
    }
    assertOrganizationRead(principal, membership, orgId);
  }

  const result = await dynamo.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `ORG#${orgId}`, SK: 'META' },
    ConsistentRead: true,
  }));
  if (!result.Item) throw new AppError(404, 'NOT_FOUND', 'The organisation was not found.');

  const record = result.Item as OrganizationRecord;
  return {
    id: orgId,
    name: record.name ?? 'Organisation',
    ...(record.description ? { description: record.description } : {}),
    ...(record.createdAt ? { createdAt: record.createdAt } : {}),
    ...(record.status ? { status: record.status } : {}),
  };
};

export const handler = handle(getOrganization);
