import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { loadEnv } from '../../config/env';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { DynamoOrganizationRepository } from './organization.repository';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  createOrganizationSchema,
  OrganizationService,
  updateMemberRoleSchema,
  updateOrganizationSchema,
} from './organization.service';

const getService = () => {
  const tableName = loadEnv().MAIN_TABLE_NAME;
  if (!tableName) throw new AppError(503, 'NOT_CONFIGURED', 'Organisation data is not configured.');
  return new OrganizationService(new DynamoOrganizationRepository(tableName));
};

export const handleOrganizations = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const service = getService();
  const method = event.requestContext.http?.method ?? 'GET';
  const path = event.rawPath ?? '';
  const orgId = event.pathParameters?.orgId;
  const userId = event.pathParameters?.userId;
  const inviteId = event.pathParameters?.inviteId;

  if (path === '/orgs' && method === 'GET') {
    return service.listOrganizations(principal);
  }
  if (path === '/orgs' && method === 'POST') {
    return service.createOrganization(principal, parseJsonBody(event, createOrganizationSchema));
  }
  if (path === '/orgs/invitations/accept' && method === 'POST') {
    return service.acceptInvitation(principal, parseJsonBody(event, acceptInvitationSchema));
  }

  if (!orgId) throw new AppError(400, 'INVALID_REQUEST', 'An organisation id is required.');

  if (path === `/orgs/${orgId}` && method === 'GET') {
    return service.getOrganization(principal, orgId);
  }
  if (path === `/orgs/${orgId}` && method === 'PATCH') {
    return service.updateOrganization(
      principal,
      orgId,
      parseJsonBody(event, updateOrganizationSchema),
    );
  }
  if (path === `/orgs/${orgId}/members` && method === 'GET') {
    return service.listMembers(principal, orgId);
  }
  if (userId && path === `/orgs/${orgId}/members/${userId}` && method === 'PATCH') {
    return service.updateMemberRole(
      principal,
      orgId,
      userId,
      parseJsonBody(event, updateMemberRoleSchema),
    );
  }
  if (userId && path === `/orgs/${orgId}/members/${userId}` && method === 'DELETE') {
    return service.removeMember(principal, orgId, userId);
  }
  if (path === `/orgs/${orgId}/invitations` && method === 'GET') {
    return service.listInvitations(principal, orgId);
  }
  if (path === `/orgs/${orgId}/invitations` && method === 'POST') {
    return service.createInvitation(
      principal,
      orgId,
      parseJsonBody(event, createInvitationSchema),
    );
  }
  if (inviteId && path === `/orgs/${orgId}/invitations/${inviteId}` && method === 'DELETE') {
    return service.revokeInvitation(principal, orgId, inviteId);
  }

  throw new AppError(404, 'NOT_FOUND', 'Route not found.');
};

export const handler = handle(handleOrganizations);
