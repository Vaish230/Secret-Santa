import { describe, expect, it } from 'vitest';
import type { EventAssignmentView } from '@sss/shared';
import { revealRequestErrorMessage, revealStateAllowsAssignment, revealViewedStorageKey, usableRevealedRecipientName, validAssignmentForEvent } from './participant-reveal';

const assignment = (eventId: string, recipientDisplayName: string): EventAssignmentView => ({
  eventId, eventName: 'Holiday Exchange', recipientDisplayName,
  minBudget: 10, maxBudget: 40, currency: 'CAD', eventDate: '2099-12-25', generatedAt: '2099-12-01T00:00:00.000Z',
  recipientQuestionnaireStatus: 'NOT_COMPLETED',
});

describe('participant-facing Reveal Party safeguards', () => {
  it('allows assignment requests only for authoritative revealed or completed states', () => {
    expect(revealStateAllowsAssignment('not_started')).toBe(false);
    expect(revealStateAllowsAssignment('revealed')).toBe(true);
    expect(revealStateAllowsAssignment('completed')).toBe(true);
    expect(revealStateAllowsAssignment(undefined)).toBe(false);
  });

  it('rejects stale event responses and missing or placeholder recipient names', () => {
    expect(validAssignmentForEvent(assignment('event-a', 'Morgan'), 'event-a')).toBe(true);
    expect(validAssignmentForEvent(assignment('event-a', 'Morgan'), 'event-b')).toBe(false);
    expect(validAssignmentForEvent(assignment('event-a', ''), 'event-a')).toBe(false);
    expect(validAssignmentForEvent(assignment('event-a', '  '), 'event-a')).toBe(false);
    expect(validAssignmentForEvent(assignment('event-a', 'Event participant'), 'event-a')).toBe(false);
    expect(usableRevealedRecipientName('  Morgan  ')).toBe(true);
  });

  it('scopes the recovery marker to both event and signed-in account', () => {
    expect(revealViewedStorageKey('event-a', 'user-a')).not.toBe(revealViewedStorageKey('event-b', 'user-a'));
    expect(revealViewedStorageKey('event-a', 'user-a')).not.toBe(revealViewedStorageKey('event-a', 'user-b'));
  });

  it('shows separate safe messages for auth, event, reveal, and transient failures', () => {
    expect(revealRequestErrorMessage(new Error('You are not a participant.'))).toContain('does not have access');
    expect(revealRequestErrorMessage(new Error('The event was not found.'))).toContain('could not be found');
    expect(revealRequestErrorMessage(new Error('The Host has not started Reveal Party yet.'))).toContain('still private');
    expect(revealRequestErrorMessage(new Error('Request timed out.'))).toContain('connection was interrupted');
  });
});
