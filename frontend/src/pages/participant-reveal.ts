import type { EventAssignmentView, EventRevealState } from '@sss/shared';

export const usableRevealedRecipientName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().toLowerCase() !== 'event participant';

export const revealStateAllowsAssignment = (state: EventRevealState | undefined): boolean =>
  state === 'revealed' || state === 'completed';

export const validAssignmentForEvent = (assignment: EventAssignmentView, eventId: string): boolean =>
  assignment.eventId === eventId && usableRevealedRecipientName(assignment.recipientDisplayName);

export const revealViewedStorageKey = (eventId: string, userId: string): string =>
  `sss:reveal-viewed:${encodeURIComponent(eventId)}:${encodeURIComponent(userId)}`;

export const revealRequestErrorMessage = (error: unknown): string => {
  const message = error instanceof Error ? error.message : '';
  const normalized = message.toLowerCase();
  if (normalized.includes('sign in') || normalized.includes('unauthorized') || normalized.includes('forbidden') || normalized.includes('not a participant') || normalized.includes('access')) {
    return 'Your signed-in account does not have access to this event assignment. Check that you joined this event with the correct account.';
  }
  if (normalized.includes('event was not found') || normalized.includes('event not found')) return 'This event could not be found or you no longer have access to it.';
  if (normalized.includes('reveal party has not started') || normalized.includes('has not started reveal')) return 'The Host has not started Reveal Party yet. Your assignment is still private.';
  if (normalized.includes('assignment was not found') || normalized.includes('no assignment was found') || normalized.includes('matching has not been generated') || normalized.includes('assignment is unavailable')) {
    return 'Your assignment is not available yet. Please retry or contact the event Host.';
  }
  if (normalized.includes('network') || normalized.includes('fetch') || normalized.includes('timed out') || normalized.includes('connection')) {
    return 'The connection was interrupted. Check your connection and retry your private assignment request.';
  }
  return message || 'An unexpected error prevented your assignment from loading. Please retry.';
};
