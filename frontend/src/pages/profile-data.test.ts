import { describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '@sss/shared';
import { EMPTY_PROFILE_FORM, hasSavedProfileDetails, loadProfile } from './profile-data';

describe('profile loading state', () => {
  it('returns an explicit error instead of sample profile values when loading fails', async () => {
    const result = await loadProfile(async () => { throw new Error('Profile service unavailable'); });

    expect(result).toEqual({ status: 'error', message: 'Profile service unavailable' });
    expect(EMPTY_PROFILE_FORM).toEqual({
      fullName: '', email: '', department: '', jobTitle: '', wishlist: '', notificationsEnabled: true,
    });
    expect(hasSavedProfileDetails(EMPTY_PROFILE_FORM)).toBe(false);
  });

  it('supports retrying after a load failure and uses only the returned profile data', async () => {
    const fetchProfile = vi.fn<() => Promise<UserProfile>>()
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValueOnce({ id: 'user-1', email: 'member@example.com', name: 'Member Name', notificationsEnabled: false, groups: [] });

    const failed = await loadProfile(fetchProfile);
    const retried = await loadProfile(fetchProfile);

    expect(failed.status).toBe('error');
    expect(retried).toEqual({ status: 'ready', values: {
      fullName: 'Member Name', email: 'member@example.com', department: '', jobTitle: '', wishlist: '', notificationsEnabled: false,
    } });
    expect(fetchProfile).toHaveBeenCalledTimes(2);
  });

  it('identifies a successfully loaded profile with no saved details as empty', async () => {
    const result = await loadProfile(async () => ({ id: 'user-1', notificationsEnabled: true, groups: [] }));

    expect(result.status).toBe('ready');
    if (result.status === 'ready') expect(hasSavedProfileDetails(result.values)).toBe(false);
  });
});
