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
export type EventRevealState = 'not_started' | 'revealed' | 'completed';
export type RevealPartyState = 'not_started' | 'waiting' | 'guessing' | 'closing' | 'results' | 'revealing' | 'giver_revealed' | 'completed';

export interface RevealPartyGuessOption {
  optionId: string;
  displayName: string;
}

export interface RevealPartyGuessResult {
  guesserName: string;
  guessedName: string;
  correct?: boolean;
  pointsAwarded?: number;
}

export interface RevealPartyLeaderboardEntry {
  displayName: string;
  score: number;
}

export interface RevealPartyRoundView {
  roundNumber: number;
  totalRounds: number;
  recipientName: string;
  giftDescription?: string;
  clues: string[];
  stageNumber?: number;
  stagePhase?: 'clue' | 'guess' | 'ended';
  secondsRemaining?: number;
  guessCount: number;
  eligibleGuessCount: number;
  everyoneSubmitted: boolean;
  isRecipient?: boolean;
  canGuess?: boolean;
  myGuessOptionId?: string;
  guessOptions?: RevealPartyGuessOption[];
  guesses?: RevealPartyGuessResult[];
  giverName?: string;
}

export interface RevealPartyRoomView {
  eventId: string;
  state: RevealPartyState;
  isHost: boolean;
  participantCount: number;
  currentRound?: RevealPartyRoundView;
  revealedRounds: RevealPartyRoundView[];
  leaderboard: RevealPartyLeaderboardEntry[];
}

export interface FriendshipObservationAnswers {
  funnyHabit?: string;
  memorableMoment?: string;
  insideJoke?: string;
  groupAssociation?: string;
}

export interface FriendshipQuestionDefinition {
  id: keyof FriendshipObservationAnswers;
  prompt: string;
  maxLength: number;
}

export const FRIENDSHIP_QUESTION_DEFINITIONS: FriendshipQuestionDefinition[] = [
  { id: 'funnyHabit', prompt: 'What is a harmless, funny habit this person has?', maxLength: 300 },
  { id: 'memorableMoment', prompt: 'What is a light-hearted memorable moment involving this person?', maxLength: 500 },
  { id: 'insideJoke', prompt: 'What is an inside joke about this person that is okay to share at Reveal Party?', maxLength: 300 },
  { id: 'groupAssociation', prompt: 'What harmless thing does your friend group associate with this person?', maxLength: 300 },
];

export interface FriendshipParticipantTarget {
  targetToken: string;
  displayName: string;
}

export interface FriendshipObservationResponse {
  targetToken: string;
  displayName: string;
  answers: FriendshipObservationAnswers;
  consentToUseAsClue: boolean;
  updatedAt?: string;
}

export interface FriendshipQuestionnaireView {
  targets: FriendshipParticipantTarget[];
  responses: FriendshipObservationResponse[];
  consentToBeDescribed: boolean;
  canEdit: boolean;
}

export interface EventSummary {
  id: string;
  orgId?: string;
  name: string;
  hostDisplayName?: string;
  hostRematchRequired?: boolean;
  description?: string;
  eventDate: string;
  participationDeadline: string;
  minBudget: number;
  maxBudget: number;
  currency?: string;
  status: EventStatus;
  participantCount: number;
  createdAt: string;
  canManage: boolean;
  isEventHost?: boolean;
  isParticipant: boolean;
  hasAssignments?: boolean;
  revealState?: EventRevealState;
}

export interface EventParticipant {
  userId?: string;
  displayName?: string;
  joinedAt?: string;
  questionnaireStatus?: 'NOT_STARTED' | 'SUBMITTED';
  questionnaireUpdatedAt?: string;
  isHost?: boolean;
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
  currency?: string;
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

export interface EventRestriction {
  giverUserId: string;
  giverDisplayName: string;
  excludedUserId: string;
  excludedDisplayName: string;
  createdAt: string;
}

export interface CreateEventRestrictionInput {
  giverUserId: string;
  excludedUserId: string;
  mutual?: boolean;
}

export interface EventMatchingStatus {
  generated: boolean;
  drawInProgress: boolean;
  participantCount: number;
  maxParticipants: number;
  exclusionCount: number;
  canGenerate: boolean;
  generatedAt?: string;
  hostRematchRequired?: boolean;
}

export type RecipientQuestionnaireStatus = 'NOT_COMPLETED' | 'NOT_SHARED' | 'SHARED' | 'UNAVAILABLE';

export interface EventAssignmentView {
  eventId: string;
  eventName: string;
  recipientDisplayName: string;
  minBudget: number;
  maxBudget: number;
  currency?: string;
  eventDate: string;
  generatedAt: string;
  recipientQuestionnaireStatus: RecipientQuestionnaireStatus;
  recipientQuestionnaire?: EventQuestionnaireAnswers;
}

export type AnonymousChatRelationship = 'ASSIGNED_RECIPIENT' | 'YOUR_SECRET_SANTA';
export interface AnonymousChatMessage {
  messageId: string;
  text: string;
  createdAt: string;
  sender: 'You' | 'Unknown';
}
export interface AnonymousChatConversation {
  relationship: AnonymousChatRelationship;
  messages: AnonymousChatMessage[];
}
