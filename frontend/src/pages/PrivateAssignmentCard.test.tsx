import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EventAssignmentView } from '@sss/shared';
import { PrivateAssignmentCard } from './PrivateAssignmentCard';

describe('private assignment reveal card', () => {
  it('shows only the authenticated endpoint result and consent-gated preference status', () => {
    const assignment: EventAssignmentView = {
      eventId: 'event-card-test', eventName: 'Holiday Exchange', recipientDisplayName: 'Casey Example',
      minBudget: 20, maxBudget: 50, currency: 'CAD', eventDate: '2099-12-25', generatedAt: '2099-12-01T00:00:00.000Z',
      recipientQuestionnaireStatus: 'NOT_SHARED',
    };
    const html = renderToStaticMarkup(createElement(PrivateAssignmentCard, { assignment }));
    expect(html).toContain('Casey Example');
    expect(html).toContain('Holiday Exchange');
    expect(html).toContain('chosen not to share');
    expect(html).not.toContain('recipientUserId');
    expect(html).not.toContain('giverUserId');
  });
});
