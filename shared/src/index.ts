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

export type EventStatus = 'draft' | 'open' | 'locked' | 'completed' | 'cancelled';

export interface EventSummary {
  id: string;
  orgId: string;
  name: string;
  description?: string;
  eventDate: string;
  participationDeadline: string;
  minBudget: number;
  maxBudget: number;
  status: EventStatus;
  participantCount: number;
  createdAt: string;
  canManage: boolean;
  isParticipant: boolean;
}

export interface EventParticipant {
  userId?: string;
  displayName?: string;
  joinedAt?: string;
  questionnaireStatus?: 'NOT_STARTED' | 'SUBMITTED';
  questionnaireUpdatedAt?: string;
}

export type QuestionnaireCustomQuestionType = 'short-text' | 'long-text' | 'single-choice' | 'multiple-choice' | 'dropdown' | 'number';
export type QuestionnaireCustomAnswer = string | string[] | number;

export interface QuestionnaireCustomQuestion {
  id: string;
  prompt: string;
  type: QuestionnaireCustomQuestionType;
  required: boolean;
  options?: string[];
  minValue?: number;
  maxValue?: number;
}

export interface LegacyQuestionnaireAnswers {
  giftPreferences?: string;
  favouriteColours?: string;
  hobbiesInterests?: string;
  giftDislikes?: string;
  budgetPreference?: { min?: number; max?: number };
  additionalInformation?: string;
  customAnswers?: Record<string, string>;
  consentToShareGiftPreferences?: boolean;
}

export interface EventQuestionnaireAnswers {
  schemaVersion: 2;
  interests: string[];
  interestsOther?: string;
  preferredGiftCategories: string[];
  preferredGiftCategoriesOther?: string;
  favouriteColours: string[];
  favouriteColoursOther?: string;
  giftCategoriesToAvoid: string[];
  giftAvoidanceDetails?: string;
  hobbies: string[];
  hobbiesOther?: string;
  additionalInformation: string;
  customAnswers: Record<string, QuestionnaireCustomAnswer>;
  consentToShareGiftPreferences: boolean;
  legacyAnswers?: LegacyQuestionnaireAnswers;
  updatedAt?: string;
}

/** Fields participants may submit. Server-owned migration and timestamp metadata are response-only. */
export type EventQuestionnaireAnswerInput = Omit<EventQuestionnaireAnswers, 'legacyAnswers' | 'updatedAt'>;

/** GET may return a current versioned response or an unmigrated legacy response during rolling upgrades. */
export type EventQuestionnaireAnswerResponse = EventQuestionnaireAnswers
  | (EventQuestionnaireAnswers & { budgetPreference?: LegacyQuestionnaireAnswers['budgetPreference'] })
  | (LegacyQuestionnaireAnswers & { updatedAt?: string });

export interface CreateEventInput {
  name: string;
  description?: string;
  eventDate: string;
  participationDeadline: string;
  minBudget: number;
  maxBudget: number;
  rules?: string;
}

export interface UpdateEventInput {
  name?: string;
  description?: string;
  eventDate?: string;
  participationDeadline?: string;
  minBudget?: number;
  maxBudget?: number;
  rules?: string;
  status?: EventStatus;
}

export interface EventInvitation {
  inviteCode: string;
  expiresAt: number;
}
