import type {
  OrganizationInvitation,
  OrganizationMember,
  OrganizationSummary,
  UpdateProfileInput,
} from '@sss/shared';
import { describe, expect, it } from 'vitest';
import type { Principal } from '../src/modules/auth/identity';
import type {
  OrganizationRepository,
} from '../src/modules/organizations/organization.repository';
import { OrganizationService } from '../src/modules/organizations/organization.service';
import type {
  ProfileRepository,
  StoredUserProfile,
} from '../src/modules/profiles/profile.repository';
import { ProfileService } from '../src/modules/profiles/profile.service';
import { AppError } from '../src/shared/http';

class InMemoryProfileRepo implements ProfileRepository {
  private readonly store = new Map<string, StoredUserProfile>();

  async getByUserId(userId: string): Promise<StoredUserProfile | undefined> {
    return this.store.get(userId);
  }

  async upsert(
    userId: string,
    input: UpdateProfileInput & { email?: string },
  ): Promise<StoredUserProfile> {
    const existing = this.store.get(userId) ?? { userId, notificationsEnabled: true };
    const next: StoredUserProfile = {
      ...existing,
      ...input,
      userId,
      notificationsEnabled: input.notificationsEnabled ?? existing.notificationsEnabled,
      updatedAt: new Date().toISOString(),
    };
    this.store.set(userId, next);
    return next;
  }
}

class InMemoryOrgRepo implements OrganizationRepository {
  private readonly orgs = new Map<string, OrganizationSummary>();
  private readonly members = new Map<string, OrganizationMember>();
  private readonly invites = new Map<string, OrganizationInvitation>();

  private memberKey(orgId: string, userId: string) {
    return `${orgId}#${userId}`;
  }

  private inviteKey(orgId: string, inviteId: string) {
    return `${orgId}#${inviteId}`;
  }

  async getOrganization(orgId: string) {
    return this.orgs.get(orgId);
  }

  async listUserOrganizations(userId: string) {
    const result: OrganizationSummary[] = [];
    for (const member of this.members.values()) {
      if (member.userId === userId) {
        const org = this.orgs.get(member.orgId);
        if (org) result.push({ ...org, role: member.role });
      }
    }
    return result;
  }

  async createOrganization(org: OrganizationSummary, creator: OrganizationMember) {
    this.orgs.set(org.id, org);
    this.members.set(this.memberKey(org.id, creator.userId), creator);
  }

  async updateOrganization(
    orgId: string,
    patch: Partial<Pick<OrganizationSummary, 'name' | 'description' | 'status' | 'settings'>>,
  ) {
    const existing = this.orgs.get(orgId);
    if (!existing) return undefined;
    const updated: OrganizationSummary = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.orgs.set(orgId, updated);
    return updated;
  }

  async getMembership(orgId: string, userId: string) {
    return this.members.get(this.memberKey(orgId, userId));
  }

  async listMembers(orgId: string) {
    return [...this.members.values()].filter((m) => m.orgId === orgId);
  }

  async upsertMember(member: OrganizationMember) {
    this.members.set(this.memberKey(member.orgId, member.userId), member);
  }

  async deleteMember(orgId: string, userId: string) {
    this.members.delete(this.memberKey(orgId, userId));
  }

  async getInvitation(orgId: string, inviteId: string) {
    return this.invites.get(this.inviteKey(orgId, inviteId));
  }

  async listInvitations(orgId: string) {
    return [...this.invites.values()].filter((i) => i.orgId === orgId);
  }

  async createInvitation(invite: OrganizationInvitation) {
    this.invites.set(this.inviteKey(invite.orgId, invite.id), invite);
  }

  async updateInvitationStatus(
    orgId: string,
    inviteId: string,
    status: OrganizationInvitation['status'],
  ) {
    const existing = this.invites.get(this.inviteKey(orgId, inviteId));
    if (existing) this.invites.set(this.inviteKey(orgId, inviteId), { ...existing, status });
  }
}

const adminUser: Principal = {
  userId: 'user-admin',
  email: 'admin@acme.com',
  name: 'Admin User',
  groups: [],
};

const colleagueUser: Principal = {
  userId: 'user-colleague',
  email: 'colleague@acme.com',
  name: 'Colleague User',
  groups: [],
};

const outsiderUser: Principal = {
  userId: 'user-outsider',
  email: 'outsider@other.com',
  name: 'Outsider',
  groups: [],
};

describe('Phase 3: Profiles & Organisations', () => {
  it('reads and updates user profiles', async () => {
    const service = new ProfileService(new InMemoryProfileRepo());
    const initial = await service.getProfile(adminUser);
    expect(initial.id).toBe('user-admin');
    expect(initial.notificationsEnabled).toBe(true);

    const updated = await service.updateProfile(adminUser, {
      department: 'Engineering',
      wishlist: 'Coffee & books',
      notificationsEnabled: false,
    });
    expect(updated.department).toBe('Engineering');
    expect(updated.wishlist).toBe('Coffee & books');
    expect(updated.notificationsEnabled).toBe(false);
  });

  it('enforces organisation creation, RBAC, isolation, and last-admin protection', async () => {
    const service = new OrganizationService(new InMemoryOrgRepo());
    const org = await service.createOrganization(adminUser, {
      name: 'Acme Engineering',
      description: 'Winter exchange org',
    });
    expect(org.role).toBe('organisation-administrator');

    // Cross-tenant / non-member isolation
    await expect(service.getOrganization(outsiderUser, org.id)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    // Cannot demote or remove last admin
    await expect(
      service.updateMemberRole(adminUser, org.id, adminUser.userId, { role: 'participant' }),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_ADMIN' });

    await expect(
      service.removeMember(adminUser, org.id, adminUser.userId),
    ).rejects.toMatchObject({ status: 409, code: 'LAST_ADMIN' });

    // Invite colleague
    const invite = await service.createInvitation(adminUser, org.id, {
      email: 'colleague@acme.com',
      role: 'participant',
    });

    // Outsider with different email cannot accept
    await expect(
      service.acceptInvitation(outsiderUser, { orgId: org.id, inviteId: invite.id }),
    ).rejects.toBeInstanceOf(AppError);

    // Colleague accepts
    const joined = await service.acceptInvitation(colleagueUser, {
      orgId: org.id,
      inviteId: invite.id,
    });
    expect(joined.role).toBe('participant');

    // Participant cannot update org settings
    await expect(
      service.updateOrganization(colleagueUser, org.id, { name: 'Hacked Name' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Admin can update org settings
    const updatedOrg = await service.updateOrganization(adminUser, org.id, {
      name: 'Acme Engineering & Product',
      settings: { allowSelfJoinByDomain: true },
    });
    expect(updatedOrg.name).toBe('Acme Engineering & Product');
    expect(updatedOrg.settings.allowSelfJoinByDomain).toBe(true);
  });
});
