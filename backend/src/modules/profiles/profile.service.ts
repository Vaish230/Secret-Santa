import type { UpdateProfileInput, UserProfile } from '@sss/shared';
import { z } from 'zod';
import type { Principal } from '../auth/identity';
import type { ProfileRepository } from './profile.repository';

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1, 'Name cannot be empty.').max(100).optional(),
  department: z.string().trim().max(100).optional(),
  jobTitle: z.string().trim().max(100).optional(),
  bio: z.string().trim().max(500).optional(),
  wishlist: z.string().trim().max(1000).optional(),
  notificationsEnabled: z.boolean().optional(),
});

export class ProfileService {
  constructor(private readonly repository: ProfileRepository) {}

  async getProfile(principal: Principal): Promise<UserProfile> {
    const stored = await this.repository.getByUserId(principal.userId);
    return {
      id: principal.userId,
      email: stored?.email ?? principal.email,
      name: stored?.name ?? principal.name,
      ...(stored?.department ? { department: stored.department } : {}),
      ...(stored?.jobTitle ? { jobTitle: stored.jobTitle } : {}),
      ...(stored?.bio ? { bio: stored.bio } : {}),
      ...(stored?.wishlist ? { wishlist: stored.wishlist } : {}),
      notificationsEnabled: stored?.notificationsEnabled ?? true,
      groups: principal.groups,
      ...(stored?.updatedAt ? { updatedAt: stored.updatedAt } : {}),
    };
  }

  async updateProfile(principal: Principal, input: UpdateProfileInput): Promise<UserProfile> {
    const updated = await this.repository.upsert(principal.userId, {
      ...input,
      ...(principal.email ? { email: principal.email } : {}),
    });
    return {
      id: principal.userId,
      email: updated.email ?? principal.email,
      name: updated.name ?? principal.name,
      ...(updated.department ? { department: updated.department } : {}),
      ...(updated.jobTitle ? { jobTitle: updated.jobTitle } : {}),
      ...(updated.bio ? { bio: updated.bio } : {}),
      ...(updated.wishlist ? { wishlist: updated.wishlist } : {}),
      notificationsEnabled: updated.notificationsEnabled,
      groups: principal.groups,
      ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}),
    };
  }
}
