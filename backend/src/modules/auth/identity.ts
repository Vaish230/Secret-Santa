import { AppError } from '../../shared/http';
import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer } from 'aws-lambda';

export type OrganizationRole =
  | 'organisation-administrator'
  | 'event-organizer'
  | 'participant';

export interface Principal {
  userId: string;
  email?: string;
  name?: string;
  groups: string[];
}

export interface OrganizationMembership {
  userId: string;
  orgId: string;
  role: OrganizationRole;
}

export interface EventAccessRecord {
  id: string;
  orgId?: string;
  ownerUserId: string;
}

export type AuthorizationAction =
  | 'organisation:read'
  | 'organisation:manage'
  | 'members:manage'
  | 'event:create'
  | 'event:read'
  | 'event:manage';

export const parseOrganizationRole = (value: unknown): OrganizationRole | undefined => {
  if (
    value === 'organisation-administrator' ||
    value === 'event-organizer' ||
    value === 'participant'
  ) return value;
  return undefined;
};

export const PLATFORM_ADMIN_GROUP = 'PlatformAdministrator';

const claimString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

const parseGroups = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return value ? [value] : [];
    }
  }
  return [];
};

export function principalFromClaims(claims: Record<string, unknown> | undefined): Principal {
  const userId = claimString(claims?.sub);
  if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'A valid sign-in is required.');

  const email = claimString(claims?.email);
  const name = claimString(claims?.name);
  return {
    userId,
    ...(email ? { email } : {}),
    ...(name ? { name } : {}),
    groups: parseGroups(claims?.['cognito:groups']),
  };
}

export function principalFromEvent(event: APIGatewayProxyEventV2): Principal {
  const context = event.requestContext as APIGatewayProxyEventV2WithJWTAuthorizer['requestContext'];
  return principalFromClaims(context.authorizer?.jwt?.claims as Record<string, unknown> | undefined);
}

export const isPlatformAdministrator = (principal: Principal): boolean =>
  principal.groups.includes(PLATFORM_ADMIN_GROUP);

export function canPerform(
  principal: Principal,
  membership: OrganizationMembership | undefined,
  action: AuthorizationAction,
  resource?: { event?: EventAccessRecord; participant?: boolean; orgId?: string },
): boolean {
  if (isPlatformAdministrator(principal)) return true;
  if (!membership || membership.userId !== principal.userId) return false;
  if (resource?.orgId && membership.orgId !== resource.orgId) return false;

  switch (membership.role) {
    case 'organisation-administrator':
      return true;
    case 'event-organizer':
      if (action === 'organisation:read' || action === 'event:create') return true;
      return (action === 'event:read' || action === 'event:manage') &&
        (resource?.event?.ownerUserId === principal.userId || (action === 'event:read' && resource?.participant === true));
    case 'participant':
      return action === 'organisation:read' ||
        (action === 'event:read' && resource?.participant === true);
  }
}

export function assertCan(
  principal: Principal,
  membership: OrganizationMembership | undefined,
  action: AuthorizationAction,
  resource?: { event?: EventAccessRecord; participant?: boolean; orgId?: string },
): void {
  if (!canPerform(principal, membership, action, resource)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.');
  }
}

export function assertOrganizationRead(
  principal: Principal,
  membership: OrganizationMembership | undefined,
  orgId?: string,
): void {
  assertCan(principal, membership, 'organisation:read', orgId ? { orgId } : undefined);
}

export function assertEventRead(
  principal: Principal,
  membership: OrganizationMembership | undefined,
  event: EventAccessRecord,
  participant: boolean,
  requestedOrgId: string,
): void {
  if (event.orgId !== requestedOrgId) {
    throw new AppError(404, 'NOT_FOUND', 'The event was not found.');
  }
  assertCan(principal, membership, 'event:read', { event, participant, orgId: requestedOrgId });
}
