import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { CurrentUser } from '@sss/shared';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';
import { AppError, handle } from '../../shared/http';
import { principalFromEvent } from './identity';

export const getCurrentUser = async (event: APIGatewayProxyEventV2): Promise<CurrentUser> => {
  const principal = principalFromEvent(event);
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'User profiles are not configured.');

  const result = await dynamo.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `USER#${principal.userId}`, SK: 'PROFILE' },
    ConsistentRead: true,
  }));
  const profile = result.Item ?? {};
  return {
    id: principal.userId,
    email: principal.email ?? (typeof profile.email === 'string' ? profile.email : undefined),
    name: principal.name ?? (typeof profile.name === 'string' ? profile.name : undefined),
    groups: principal.groups,
  };
};

export const handler = handle<CurrentUser>(getCurrentUser);
