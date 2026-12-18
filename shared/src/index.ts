export type ApiResponse<T> =
  { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export interface Health {
  status: 'ok';
  stage: string;
}

export type OrganizationRole =
  | 'organisation-administrator'
  | 'event-organizer'
  | 'participant';

export interface CurrentUser {
  id: string;
  email?: string;
  name?: string;
  groups: string[];
}

export interface UserProfile {
  id: string;
  email?: string;
  name?: string;
  department?: string;
  jobTitle?: string;
  bio?: string;
  wishlist?: string;
  notificationsEnabled: boolean;
  groups: string[];
  updatedAt?: string;
}

export interface UpdateProfileInput {
  name?: string;
  department?: string;
  jobTitle?: string;
  bio?: string;
  wishlist?: string;
  notificationsEnabled?: boolean;
}

export interface OrganizationSettings {
  defaultBudgetCurrency: string;
  allowSelfJoinByDomain: boolean;
  requireApprovalForEvents: boolean;
  allowAnonymousChat: boolean;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  description?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  role?: OrganizationRole;
  settings: OrganizationSettings;
  createdAt: string;
  updatedAt?: string;
}

export interface CreateOrganizationInput {
  name: string;
  description?: string;
  settings?: Partial<OrganizationSettings>;
}

export interface UpdateOrganizationInput {
  name?: string;
  description?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
  settings?: Partial<OrganizationSettings>;
}

export interface OrganizationMember {
  orgId: string;
  userId: string;
  email?: string;
  name?: string;
  department?: string;
  role: OrganizationRole;
  joinedAt: string;
}

export interface UpdateMemberRoleInput {
  role: OrganizationRole;
}

export interface OrganizationInvitation {
  id: string;
  orgId: string;
  email: string;
  role: OrganizationRole;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED';
  invitedBy: string;
  createdAt: string;
  expiresAt?: number;
}

export interface CreateInvitationInput {
  email: string;
  role: OrganizationRole;
}

export interface AcceptInvitationInput {
  orgId: string;
  inviteId: string;
}
