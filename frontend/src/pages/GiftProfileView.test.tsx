import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EventQuestionnaireAnswers, QuestionnaireCustomQuestion } from '@sss/shared';
import { GiftProfileView } from './GiftProfileView';
import {
  EMPTY_QUESTIONNAIRE_ANSWERS,
  dashboardTabUrl,
  hydrateQuestionnaireAnswers,
  initialQuestionnaireProfileUiState,
  questionnaireAnswerInput,
  questionnaireProfileUiReducer,
  questionnaireViewMode,
  visibleLegacyQuestionnaireAnswers,
} from './questionnaire-profile';

const savedAnswers: EventQuestionnaireAnswers = {
  ...EMPTY_QUESTIONNAIRE_ANSWERS,
  interests: ['Technology', 'Sports', 'Reading'],
  preferredGiftCategories: ['Books and stationery', 'Technology and gadgets'],
  favouriteColours: ['Blue', 'Black'],
  hobbies: ['Photography'],
  giftCategoriesToAvoid: ['Perfumes', 'Decorative items'],
  additionalInformation: 'I enjoy useful gifts.',
  customAnswers: { 'custom-question': 'Chocolate' },
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const questions: QuestionnaireCustomQuestion[] = [{
  id: 'custom-question', prompt: 'Favourite snack?', type: 'short-text', required: true,
}];

describe('saved Gift Profile state', () => {
  it('shows the read-only Gift Profile with saved fields and no form controls', () => {
    const html = renderToStaticMarkup(createElement(GiftProfileView, { answers: savedAnswers, questions, onEdit: () => undefined }));

    expect(html).toContain('Your Gift Profile');
    expect(html).toContain('Technology');
    expect(html).toContain('Books and stationery');
    expect(html).toContain('Blue');
    expect(html).toContain('Photography');
    expect(html).toContain('Perfumes');
    expect(html).not.toContain('Budget preference');
    expect(html).toContain('I enjoy useful gifts.');
    expect(html).toContain('Favourite snack?');
    expect(html).toContain('Chocolate');
    expect(html).toContain('Edit My Preferences');
    expect(html).not.toMatch(/<(input|textarea|select)\b/i);
  });

  it('shows consented recipient preferences without owner-only copy or edit controls', () => {
    const html = renderToStaticMarkup(createElement(GiftProfileView, {
      answers: { ...savedAnswers, consentToShareGiftPreferences: true },
      questions,
      viewAsRecipient: true,
    }));

    expect(html).toContain('Recipient Gift Preferences');
    expect(html).toContain('These gift preferences were shared by your recipient.');
    expect(html).toContain('Technology');
    expect(html).not.toContain('Edit My Preferences');
    expect(html).not.toContain('private to you');
  });

  it('hides empty optional sections', () => {
    const html = renderToStaticMarkup(createElement(GiftProfileView, {
      answers: { ...EMPTY_QUESTIONNAIRE_ANSWERS, interests: ['Reading'] }, questions: [], onEdit: () => undefined,
    }));

    expect(html).toContain('Interests');
    expect(html).not.toContain('Preferred gifts');
    expect(html).not.toContain('Favourite colours');
    expect(html).not.toContain('Budget preference');
    expect(html).not.toContain('Additional information');
  });

  it('prepopulates the structured editor, transitions to edit mode and returns to saved mode after save', () => {
    const prepopulated = hydrateQuestionnaireAnswers(savedAnswers);
    expect(prepopulated).toMatchObject({
      interests: savedAnswers.interests,
      preferredGiftCategories: savedAnswers.preferredGiftCategories,
      favouriteColours: savedAnswers.favouriteColours,
      hobbies: savedAnswers.hobbies,
      giftCategoriesToAvoid: savedAnswers.giftCategoriesToAvoid,
      additionalInformation: savedAnswers.additionalInformation,
      customAnswers: savedAnswers.customAnswers,
    });

    const loaded = questionnaireProfileUiReducer(initialQuestionnaireProfileUiState, { type: 'loaded', hasSavedAnswers: true });
    expect(questionnaireViewMode(loaded)).toBe('saved');
    const editing = questionnaireProfileUiReducer(loaded, { type: 'edit' });
    expect(questionnaireViewMode(editing)).toBe('editing');
    const saved = questionnaireProfileUiReducer(editing, { type: 'saved' });
    expect(questionnaireViewMode(saved)).toBe('saved');
  });

  it('restores saved state and answers from the API response after a page reload', () => {
    const restoredAnswers = hydrateQuestionnaireAnswers(savedAnswers);
    const restoredUi = questionnaireProfileUiReducer(initialQuestionnaireProfileUiState, {
      type: 'loaded', hasSavedAnswers: true,
    });

    expect(questionnaireViewMode(restoredUi)).toBe('saved');
    expect(restoredAnswers).toEqual(savedAnswers);
    const reloadedUrl = new URL(dashboardTabUrl('http://localhost/events/event-1?orgId=org-1', 'questionnaire'));
    expect(reloadedUrl.searchParams.get('tab')).toBe('questionnaire');
    expect(reloadedUrl.searchParams.get('orgId')).toBe('org-1');
  });

  it('keeps older questionnaire answers visible in the saved profile', () => {
    const html = renderToStaticMarkup(createElement(GiftProfileView, {
      answers: { ...EMPTY_QUESTIONNAIRE_ANSWERS, legacyAnswers: { giftPreferences: 'Tea and books', customAnswers: { 'old-id': 'Vintage items' } } },
      questions: [], onEdit: () => undefined,
    }));

    expect(html).toContain('Earlier answers kept from the previous questionnaire');
    expect(html).toContain('Tea and books');
    expect(html).toContain('Vintage items');
  });

  it('accepts a version 2 response containing legacyAnswers and updatedAt without dropping either', () => {
    const response: EventQuestionnaireAnswers = {
      ...savedAnswers,
      legacyAnswers: { giftPreferences: 'Tea from old form', customAnswers: { 'old-question': 'Green tea' } },
      updatedAt: '2026-12-08T12:00:00.000Z',
    };
    const hydrated = hydrateQuestionnaireAnswers(response);

    expect(hydrated.schemaVersion).toBe(2);
    expect(hydrated.legacyAnswers).toEqual(response.legacyAnswers);
    expect(hydrated.updatedAt).toBe(response.updatedAt);
    expect(hydrated.interests).toEqual(response.interests);
    expect(hydrated.customAnswers).toEqual(response.customAnswers);
  });

  it('normalizes an older unversioned response while preserving its answers and timestamp', () => {
    const hydrated = hydrateQuestionnaireAnswers({
      giftPreferences: 'Tea and books',
      favouriteColours: 'Blue',
      hobbiesInterests: 'Photography',
      giftDislikes: 'Perfumes',
      budgetPreference: { min: 500, max: 1000 },
      additionalInformation: 'Practical gifts please.',
      customAnswers: { 'old-question': 'Dark chocolate' },
      updatedAt: '2025-12-01T00:00:00.000Z',
    });

    expect(hydrated.schemaVersion).toBe(2);
    expect(hydrated.legacyAnswers).toMatchObject({
      giftPreferences: 'Tea and books', favouriteColours: 'Blue', hobbiesInterests: 'Photography',
      giftDislikes: 'Perfumes', budgetPreference: { min: 500, max: 1000 },
      additionalInformation: 'Practical gifts please.', customAnswers: { 'old-question': 'Dark chocolate' },
    });
    expect(visibleLegacyQuestionnaireAnswers(hydrated.legacyAnswers)).not.toHaveProperty('budgetPreference');
    expect(hydrated.updatedAt).toBe('2025-12-01T00:00:00.000Z');
    const html = renderToStaticMarkup(createElement(GiftProfileView, { answers: hydrated, questions: [], onEdit: () => undefined }));
    expect(html).not.toContain('Budget preference');
    expect(html).not.toContain('₹500');
  });

  it('keeps old version 2 budget values in legacy data without showing them in the Gift Profile', () => {
    const oldVersion2 = {
      ...savedAnswers,
      budgetPreference: { min: 500, max: 1000 },
    } as EventQuestionnaireAnswers & { budgetPreference: { min: number; max: number } };
    const hydrated = hydrateQuestionnaireAnswers(oldVersion2);
    const html = renderToStaticMarkup(createElement(GiftProfileView, { answers: hydrated, questions: [], onEdit: () => undefined }));

    expect(hydrated.legacyAnswers?.budgetPreference).toEqual({ min: 500, max: 1000 });
    expect(html).not.toContain('Budget preference');
    expect(html).not.toContain('₹500');
  });

  it('safely defaults optional fields missing from a version 2 response', () => {
    const partial = {
      schemaVersion: 2 as const,
      interests: ['Reading'],
    } as EventQuestionnaireAnswers;
    const hydrated = hydrateQuestionnaireAnswers(partial);

    expect(hydrated.interests).toEqual(['Reading']);
    expect(hydrated.preferredGiftCategories).toEqual([]);
    expect(hydrated.favouriteColours).toEqual([]);
    expect(hydrated.hobbies).toEqual([]);
    expect(hydrated.customAnswers).toEqual({});
    expect(hydrated.additionalInformation).toBe('');
    expect(hydrated.updatedAt).toBeUndefined();
  });

  it('excludes response-only metadata from edits while retaining saved answer fields', () => {
    const response: EventQuestionnaireAnswers = {
      ...savedAnswers,
      legacyAnswers: { giftPreferences: 'Tea from old form' },
      updatedAt: '2026-12-08T12:00:00.000Z',
    };
    const payload = questionnaireAnswerInput(hydrateQuestionnaireAnswers(response));

    expect(payload).toMatchObject({
      schemaVersion: 2,
      interests: ['Technology', 'Sports', 'Reading'],
      customAnswers: { 'custom-question': 'Chocolate' },
    });
    expect(payload).not.toHaveProperty('legacyAnswers');
    expect(payload).not.toHaveProperty('updatedAt');
  });
});
