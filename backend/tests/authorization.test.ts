import { describe, expect, it } from 'vitest';
import { AppError } from '../src/shared/http';
import {
  assertEventRead,
  assertOrganizationRead,
  canPerform,
  principalFromClaims,
  principalFromEvent,
  type EventAccessRecord,
  type OrganizationMembership,
  type Principal,
} from '../src/modules/auth/identity';

const principal: Principal = { userId: 'user-a', groups: [] };
const membership = (role: OrganizationMembership['role'], orgId = 'org-a'): OrganizationMembership => ({
  userId: principal.userId,
  orgId,
  role,
});
const event: EventAccessRecord = { id: 'event-a', orgId: 'org-a', ownerUserId: 'user-a' };
const caught = (fn: () => void) => {
  try { fn(); } catch (error) { return error; }
  return undefined;
};

describe('identity and organisation authorization', () => {
  it('rejects missing or malformed authenticated claims', () => {
    expect(() => principalFromClaims(undefined)).toThrowError(AppError);
    const requestWithoutAuthorizer = { requestContext: {} } as Parameters<typeof principalFromEvent>[0];
    expect(caught(() => principalFromEvent(requestWithoutAuthorizer))).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(caught(() => principalFromClaims({ email: 'someone@example.com' }))).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('denies cross-tenant organisation access', () => {
    expect(caught(() => assertOrganizationRead(principal, membership('participant', 'org-b'), 'org-a'))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(caught(() => assertOrganizationRead(principal, undefined))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('enforces event ownership and participant membership to prevent IDOR', () => {
    expect(() => assertEventRead(principal, membership('event-organizer'), event, false, 'org-a')).not.toThrow();
    expect(caught(() => assertEventRead(principal, membership('event-organizer'), { ...event, ownerUserId: 'someone-else' }, false, 'org-a'))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(caught(() => assertEventRead(principal, membership('participant'), event, false, 'org-a'))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(() => assertEventRead(principal, membership('participant'), event, true, 'org-a')).not.toThrow();
  });

  it('does not let a tenant member substitute another tenant or event path id', () => {
    expect(caught(() => assertEventRead(principal, membership('organisation-administrator'), event, false, 'org-b'))).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(caught(() => assertEventRead(principal, membership('organisation-administrator', 'org-b'), event, false, 'org-a'))).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('allows platform administrators through the global Cognito group only', () => {
    const platformAdmin = { ...principal, groups: ['PlatformAdministrator'] };
    expect(() => assertOrganizationRead(platformAdmin, undefined)).not.toThrow();
    expect(() => assertEventRead(platformAdmin, undefined, event, false, 'org-a')).not.toThrow();
  });

  it('applies a separate permission matrix to organisation, organiser, and participant roles', () => {
    expect(canPerform(principal, membership('organisation-administrator'), 'members:manage')).toBe(true);
    expect(canPerform(principal, membership('event-organizer'), 'event:create')).toBe(true);
    expect(canPerform(principal, membership('event-organizer'), 'members:manage')).toBe(false);
    expect(canPerform(principal, membership('participant'), 'event:read', { event, participant: true, orgId: 'org-a' })).toBe(true);
    expect(canPerform(principal, membership('participant'), 'event:manage', { event, participant: true, orgId: 'org-a' })).toBe(false);
    expect(canPerform(principal, membership('participant', 'org-b'), 'event:read', { event, participant: true, orgId: 'org-a' })).toBe(false);
  });
});
