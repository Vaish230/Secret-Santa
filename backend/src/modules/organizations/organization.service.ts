import { randomUUID } from 'node:crypto';
import type {
  AcceptInvitationInput,
  CreateInvitationInput,
  CreateOrganizationInput,
  OrganizationInvitation,
  OrganizationMember,
  OrganizationSummary,
  UpdateMemberRoleInput,
  UpdateOrganizationInput,
} from '@sss/shared';
import { z } from 'zod';
import { AppError } from '../../shared/http';
import {
  assertCan,
  assertOrganizationRead,
  isPlatformAdministrator,
  type OrganizationMembership,
  type Principal,
} from '../auth/identity';
import {
  DEFAULT_ORG_SETTINGS,
  type OrganizationRepository,
} from './organization.repository';

const roleSchema = z.enum(['organisation-administrator', 'event-organizer', 'participant']);

const settingsPatchSchema = z.object({
  defaultBudgetCurrency: z.string().trim().min(3).max(6).optional(),
  allowSelfJoinByDomain: z.boolean().optional(),
  requireApprovalForEvents: z.boolean().optional(),
  allowAnonymousChat: z.boolean().optional(),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Organisation name must be at least 2 characters.').max(120),
  description: z.string().trim().max(500).optional(),
  settings: settingsPatchSchema.optional(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  settings: settingsPatchSchema.optional(),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email('A valid email address is required.'),
  role: roleSchema,
});

export const updateMemberRoleSchema = z.object({
  role: roleSchema,
});

export const acceptInvitationSchema = z.object({
  orgId: z.string().trim().min(1),
  inviteId: z.string().trim().min(1),
});

export class OrganizationService {
  constructor(private readonly repository: OrganizationRepository) {}

  private async resolveMembership(
    principal: Principal,
    orgId: string,
  ): Promise<OrganizationMembership | undefined> {
    if (isPlatformAdministrator(principal)) return undefined;
    const member = await this.repository.getMembership(orgId, principal.userId);
    return member ? { userId: principal.userId, orgId, role: member.role } : undefined;
  }

  async listOrganizations(principal: Principal): Promise<OrganizationSummary[]> {
    return this.repository.listUserOrganizations(principal.userId);
  }

  async createOrganization(
    principal: Principal,
    input: CreateOrganizationInput,
  ): Promise<OrganizationSummary> {
    const now = new Date().toISOString();
    const orgId = `org_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const org: OrganizationSummary = {
      id: orgId,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      status: 'ACTIVE',
      role: 'organisation-administrator',
      settings: {
        ...DEFAULT_ORG_SETTINGS,
        ...input.settings,
      },
      createdAt: now,
    };
    const creator: OrganizationMember = {
      orgId,
      userId: principal.userId,
      ...(principal.email ? { email: principal.email } : {}),
      ...(principal.name ? { name: principal.name } : {}),
      role: 'organisation-administrator',
      joinedAt: now,
    };
    await this.repository.createOrganization(org, creator);
    return org;
  }

  async getOrganization(principal: Principal, orgId: string): Promise<OrganizationSummary> {
    const membership = await this.resolveMembership(principal, orgId);
    assertOrganizationRead(principal, membership, orgId);

    const org = await this.repository.getOrganization(orgId);
    if (!org) throw new AppError(404, 'NOT_FOUND', 'The organisation was not found.');
    return { ...org, ...(membership ? { role: membership.role } : {}) };
  }

  async updateOrganization(
    principal: Principal,
    orgId: string,
    input: UpdateOrganizationInput,
  ): Promise<OrganizationSummary> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'organisation:manage', { orgId });

    const existing = await this.repository.getOrganization(orgId);
    if (!existing) throw new AppError(404, 'NOT_FOUND', 'The organisation was not found.');

    const updated = await this.repository.updateOrganization(orgId, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.settings
        ? { settings: { ...existing.settings, ...input.settings } }
        : {}),
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'The organisation was not found.');
    return { ...updated, ...(membership ? { role: membership.role } : {}) };
  }

  async listMembers(principal: Principal, orgId: string): Promise<OrganizationMember[]> {
    const membership = await this.resolveMembership(principal, orgId);
    assertOrganizationRead(principal, membership, orgId);
    return this.repository.listMembers(orgId);
  }

  async updateMemberRole(
    principal: Principal,
    orgId: string,
    targetUserId: string,
    input: UpdateMemberRoleInput,
  ): Promise<OrganizationMember> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'members:manage', { orgId });

    const target = await this.repository.getMembership(orgId, targetUserId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Organisation member not found.');

    if (
      target.role === 'organisation-administrator' &&
      input.role !== 'organisation-administrator'
    ) {
      const members = await this.repository.listMembers(orgId);
      const adminCount = members.filter((m) => m.role === 'organisation-administrator').length;
      if (adminCount <= 1) {
        throw new AppError(
          409,
          'LAST_ADMIN',
          'Cannot demote the last organisation administrator.',
        );
      }
    }

    const updated: OrganizationMember = { ...target, role: input.role };
    await this.repository.upsertMember(updated);
    return updated;
  }

  async removeMember(principal: Principal, orgId: string, targetUserId: string): Promise<{ removed: true }> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'members:manage', { orgId });

    const target = await this.repository.getMembership(orgId, targetUserId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Organisation member not found.');

    if (target.role === 'organisation-administrator') {
      const members = await this.repository.listMembers(orgId);
      const adminCount = members.filter((m) => m.role === 'organisation-administrator').length;
      if (adminCount <= 1) {
        throw new AppError(
          409,
          'LAST_ADMIN',
          'Cannot remove the last organisation administrator.',
        );
      }
    }

    await this.repository.deleteMember(orgId, targetUserId);
    return { removed: true };
  }

  async listInvitations(principal: Principal, orgId: string): Promise<OrganizationInvitation[]> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'members:manage', { orgId });
    return this.repository.listInvitations(orgId);
  }

  async createInvitation(
    principal: Principal,
    orgId: string,
    input: CreateInvitationInput,
  ): Promise<OrganizationInvitation> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'members:manage', { orgId });

    const org = await this.repository.getOrganization(orgId);
    if (!org) throw new AppError(404, 'NOT_FOUND', 'The organisation was not found.');

    const now = new Date();
    const invite: OrganizationInvitation = {
      id: `inv_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      orgId,
      email: input.email.toLowerCase(),
      role: input.role,
      status: 'PENDING',
      invitedBy: principal.userId,
      createdAt: now.toISOString(),
      expiresAt: Math.floor(now.getTime() / 1000) + 14 * 24 * 60 * 60,
    };
    await this.repository.createInvitation(invite);
    return invite;
  }

  async revokeInvitation(
    principal: Principal,
    orgId: string,
    inviteId: string,
  ): Promise<{ revoked: true }> {
    const membership = await this.resolveMembership(principal, orgId);
    assertCan(principal, membership, 'members:manage', { orgId });

    const invite = await this.repository.getInvitation(orgId, inviteId);
    if (!invite) throw new AppError(404, 'NOT_FOUND', 'Invitation not found.');
    if (invite.status !== 'PENDING') {
      throw new AppError(409, 'INVALID_STATE', 'Only pending invitations can be revoked.');
    }

    await this.repository.updateInvitationStatus(orgId, inviteId, 'REVOKED');
    return { revoked: true };
  }

  async acceptInvitation(
    principal: Principal,
    input: AcceptInvitationInput,
  ): Promise<OrganizationMember> {
    const invite = await this.repository.getInvitation(input.orgId, input.inviteId);
    if (!invite || invite.status !== 'PENDING') {
      throw new AppError(404, 'NOT_FOUND', 'Invitation is invalid or no longer pending.');
    }
    if (invite.expiresAt && invite.expiresAt < Math.floor(Date.now() / 1000)) {
      throw new AppError(410, 'EXPIRED', 'This invitation has expired.');
    }
    if (!principal.email || principal.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This invitation was issued to a different email address.',
      );
    }

    const member: OrganizationMember = {
      orgId: input.orgId,
      userId: principal.userId,
      email: principal.email,
      ...(principal.name ? { name: principal.name } : {}),
      role: invite.role,
      joinedAt: new Date().toISOString(),
    };
    await this.repository.upsertMember(member);
    await this.repository.updateInvitationStatus(input.orgId, input.inviteId, 'ACCEPTED');
    return member;
  }
}
