import type { UserProfile } from '@sss/shared';

export interface ProfileFormValues {
  fullName: string;
  email: string;
  department: string;
  jobTitle: string;
  wishlist: string;
  notificationsEnabled: boolean;
}

export const EMPTY_PROFILE_FORM: ProfileFormValues = {
  fullName: '',
  email: '',
  department: '',
  jobTitle: '',
  wishlist: '',
  notificationsEnabled: true,
};

export const profileFormValues = (profile: UserProfile): ProfileFormValues => ({
  fullName: profile.name ?? '',
  email: profile.email ?? '',
  department: profile.department ?? '',
  jobTitle: profile.jobTitle ?? '',
  wishlist: profile.wishlist ?? '',
  notificationsEnabled: profile.notificationsEnabled,
});

export const hasSavedProfileDetails = (profile: ProfileFormValues): boolean =>
  Boolean(profile.fullName || profile.email || profile.department || profile.jobTitle || profile.wishlist);

export type ProfileLoadResult =
  | { status: 'ready'; values: ProfileFormValues }
  | { status: 'error'; message: string };

export const loadProfile = async (fetchProfile: () => Promise<UserProfile>): Promise<ProfileLoadResult> => {
  try {
    const profile = await fetchProfile();
    return { status: 'ready', values: profileFormValues(profile) };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unable to load your profile.',
    };
  }
};
