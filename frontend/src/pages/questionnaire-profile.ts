import type { EventQuestionnaireAnswerInput, EventQuestionnaireAnswerResponse, EventQuestionnaireAnswers, LegacyQuestionnaireAnswers } from '@sss/shared';

export const EMPTY_QUESTIONNAIRE_ANSWERS: EventQuestionnaireAnswers = {
  schemaVersion: 2,
  interests: [],
  preferredGiftCategories: [],
  favouriteColours: [],
  giftCategoriesToAvoid: [],
  hobbies: [],
  additionalInformation: '',
  customAnswers: {},
  consentToShareGiftPreferences: false,
};

export type QuestionnaireViewMode = 'editing' | 'saved';

export interface QuestionnaireProfileUiState {
  hasSavedAnswers: boolean;
  editing: boolean;
}

export type QuestionnaireProfileUiAction =
  | { type: 'loaded'; hasSavedAnswers: boolean }
  | { type: 'edit' }
  | { type: 'saved' };

export const initialQuestionnaireProfileUiState: QuestionnaireProfileUiState = {
  hasSavedAnswers: false,
  editing: false,
};

export const questionnaireProfileUiReducer = (
  state: QuestionnaireProfileUiState,
  action: QuestionnaireProfileUiAction,
): QuestionnaireProfileUiState => {
  if (action.type === 'loaded') return { hasSavedAnswers: action.hasSavedAnswers, editing: false };
  if (action.type === 'edit') return state.hasSavedAnswers ? { ...state, editing: true } : state;
  return { hasSavedAnswers: true, editing: false };
};

export const questionnaireViewMode = (state: QuestionnaireProfileUiState): QuestionnaireViewMode =>
  state.hasSavedAnswers && !state.editing ? 'saved' : 'editing';

export const dashboardTabUrl = (href: string, tab: string): string => {
  const url = new URL(href);
  if (tab === 'overview') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  return url.toString();
};

export const hydrateQuestionnaireAnswers = (
  saved: EventQuestionnaireAnswerResponse | null | undefined,
): EventQuestionnaireAnswers => {
  if (!saved) return { ...EMPTY_QUESTIONNAIRE_ANSWERS };
  if (!('schemaVersion' in saved) || saved.schemaVersion !== 2) {
    const legacy = saved as LegacyQuestionnaireAnswers & { updatedAt?: string };
    return {
      ...EMPTY_QUESTIONNAIRE_ANSWERS,
      consentToShareGiftPreferences: legacy.consentToShareGiftPreferences ?? false,
      legacyAnswers: {
        ...(legacy.giftPreferences !== undefined ? { giftPreferences: legacy.giftPreferences } : {}),
        ...(legacy.favouriteColours !== undefined ? { favouriteColours: legacy.favouriteColours } : {}),
        ...(legacy.hobbiesInterests !== undefined ? { hobbiesInterests: legacy.hobbiesInterests } : {}),
        ...(legacy.giftDislikes !== undefined ? { giftDislikes: legacy.giftDislikes } : {}),
        ...(legacy.budgetPreference !== undefined ? { budgetPreference: legacy.budgetPreference } : {}),
        ...(legacy.additionalInformation !== undefined ? { additionalInformation: legacy.additionalInformation } : {}),
        ...(legacy.customAnswers !== undefined ? { customAnswers: legacy.customAnswers } : {}),
        ...(legacy.consentToShareGiftPreferences !== undefined ? { consentToShareGiftPreferences: legacy.consentToShareGiftPreferences } : {}),
      },
      ...(typeof legacy.updatedAt === 'string' ? { updatedAt: legacy.updatedAt } : {}),
    };
  }
  const versioned = saved as EventQuestionnaireAnswers & { budgetPreference?: LegacyQuestionnaireAnswers['budgetPreference'] };
  const { budgetPreference: olderBudgetPreference, ...currentAnswers } = versioned;
  const preservedLegacyAnswers = {
    ...versioned.legacyAnswers,
    ...(olderBudgetPreference ? { budgetPreference: olderBudgetPreference } : {}),
  };
  return {
    ...EMPTY_QUESTIONNAIRE_ANSWERS,
    ...currentAnswers,
    interests: Array.isArray(saved.interests) ? saved.interests : [],
    preferredGiftCategories: Array.isArray(saved.preferredGiftCategories) ? saved.preferredGiftCategories : [],
    favouriteColours: Array.isArray(saved.favouriteColours) ? saved.favouriteColours : [],
    giftCategoriesToAvoid: Array.isArray(saved.giftCategoriesToAvoid) ? saved.giftCategoriesToAvoid : [],
    hobbies: Array.isArray(saved.hobbies) ? saved.hobbies : [],
    additionalInformation: typeof saved.additionalInformation === 'string' ? saved.additionalInformation : '',
    customAnswers: saved.customAnswers ?? {},
    consentToShareGiftPreferences: saved.consentToShareGiftPreferences ?? false,
    ...(Object.keys(preservedLegacyAnswers).length ? { legacyAnswers: preservedLegacyAnswers } : {}),
  };
};

/** Remove response-only metadata before sending an edit to the strict PUT validator. */
export const questionnaireAnswerInput = (answers: EventQuestionnaireAnswers): EventQuestionnaireAnswerInput => {
  const { legacyAnswers, updatedAt, ...input } = answers;
  void legacyAnswers;
  void updatedAt;
  return input;
};

export const visibleLegacyQuestionnaireAnswers = (legacy: LegacyQuestionnaireAnswers | undefined): Partial<LegacyQuestionnaireAnswers> => {
  if (!legacy) return {};
  const { budgetPreference: _budgetPreference, ...visible } = legacy;
  void _budgetPreference;
  return visible;
};

export interface GiftProfileSection {
  title: string;
  values: string[];
}

const selectionsWithOther = (selected: string[] | undefined, other?: string): string[] => {
  const values = selected ?? [];
  return [...values.filter((value) => value !== 'Other'), ...(values.includes('Other') ? [other?.trim() || 'Other'] : [])];
};

export const giftProfileSections = (answers: EventQuestionnaireAnswers): GiftProfileSection[] => {
  const sections: GiftProfileSection[] = [];
  const add = (title: string, values: string[] | undefined) => {
    const cleaned = (values ?? []).map((value) => value.trim()).filter(Boolean);
    if (cleaned.length) sections.push({ title, values: cleaned });
  };
  add('Interests', selectionsWithOther(answers.interests, answers.interestsOther));
  add('Preferred gifts', selectionsWithOther(answers.preferredGiftCategories, answers.preferredGiftCategoriesOther));
  add('Favourite colours', selectionsWithOther(answers.favouriteColours, answers.favouriteColoursOther));
  add('Hobbies', selectionsWithOther(answers.hobbies, answers.hobbiesOther));
  add('Things to avoid', answers.giftCategoriesToAvoid);
  if (answers.giftAvoidanceDetails?.trim()) {
    add('Avoidance details', [answers.giftAvoidanceDetails]);
  }
  add('Additional information', [answers.additionalInformation]);
  return sections;
};

export const formatCustomAnswer = (answer: string | string[] | number): string =>
  Array.isArray(answer) ? answer.join(', ') : String(answer);
