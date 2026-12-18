import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { UserProfile } from '@sss/shared';
import { loadEnv } from '../../config/env';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { DynamoProfileRepository } from './profile.repository';
import { ProfileService, updateProfileSchema } from './profile.service';

const getService = () => {
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'User profiles are not configured.');
  return new ProfileService(new DynamoProfileRepository(tableName));
};

export const handleProfile = async (event: APIGatewayProxyEventV2): Promise<UserProfile> => {
  const principal = principalFromEvent(event);
  const service = getService();
  const method = event.requestContext.http?.method ?? 'GET';

  if (method === 'GET') {
    return service.getProfile(principal);
  }
  if (method === 'PATCH' || method === 'PUT') {
    const body = parseJsonBody(event, updateProfileSchema);
    return service.updateProfile(principal, body);
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};

export const handler = handle<UserProfile>(handleProfile);
