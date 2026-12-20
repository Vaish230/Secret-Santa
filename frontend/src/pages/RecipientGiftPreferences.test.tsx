import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EMPTY_QUESTIONNAIRE_ANSWERS } from './questionnaire-profile';
import { RecipientGiftPreferences } from './RecipientGiftPreferences';

describe('private recipient gift preferences', () => {
  it('shows the incomplete-profile message', () => {
    const html = renderToStaticMarkup(createElement(RecipientGiftPreferences, { status: 'NOT_COMPLETED' }));
    expect(html).toContain("Your recipient hasn&#x27;t completed their gift profile yet.");
  });

  it('shows the opt-out message when the recipient completed but did not consent', () => {
    const html = renderToStaticMarkup(createElement(RecipientGiftPreferences, { status: 'NOT_SHARED' }));
    expect(html).toContain('Your recipient has chosen not to share their gift preferences.');
  });

  it('shows preferences only for the explicit shared state', () => {
    const html = renderToStaticMarkup(createElement(RecipientGiftPreferences, {
      status: 'SHARED',
      answers: { ...EMPTY_QUESTIONNAIRE_ANSWERS, interests: ['Reading'], consentToShareGiftPreferences: true },
    }));
    expect(html).toContain('Recipient Gift Preferences');
    expect(html).toContain('Reading');
  });

  it('shows a technical-error message when shared data is unavailable', () => {
    const html = renderToStaticMarkup(createElement(RecipientGiftPreferences, { status: 'UNAVAILABLE' }));
    expect(html).toContain('couldn&#x27;t load your recipient&#x27;s gift preferences');
  });

  it('does not render answers if the shared status has no preference payload', () => {
    const html = renderToStaticMarkup(createElement(RecipientGiftPreferences, { status: 'SHARED' }));
    expect(html).toContain('couldn&#x27;t load your recipient&#x27;s gift preferences');
    expect(html).not.toContain('Recipient Gift Preferences');
  });
});
