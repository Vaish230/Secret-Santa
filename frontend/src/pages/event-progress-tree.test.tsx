import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EventSummary } from '@sss/shared';
import { buildProgressMilestones, ProgressTree } from './EventDashboardPage';

const event = (overrides: Partial<EventSummary> = {}) => ({
  isParticipant: true,
  hasAssignments: false,
  revealState: 'not_started',
  ...overrides,
}) as EventSummary;

describe('event progress tree', () => {
  it('marks only verified participant and event milestones complete', () => {
    const milestones = buildProgressMilestones(event({ hasAssignments: true }), true, false, true);
    expect(milestones.map(({ done }) => done)).toEqual([true, true, false, true, true, false]);
    expect(milestones.map(({ owner }) => owner)).toEqual(['You', 'You', 'You', 'Event', 'You', 'Event']);
  });

  it('renders the milestone list accessibly with its saved progress count', () => {
    const html = renderToStaticMarkup(createElement(ProgressTree, {
      event: event({ hasAssignments: true, revealState: 'completed' }),
      questionnaireDone: true,
      friendshipDone: true,
      giftSubmitted: false,
    }));
    expect(html).toContain('Exchange progress · 5/6');
    expect(html).toContain('aria-label="Exchange progress milestones"');
    expect(html).toContain('Matching generated');
    expect(html).toContain('· Event');
    expect(html).toContain('· You');
  });
});
