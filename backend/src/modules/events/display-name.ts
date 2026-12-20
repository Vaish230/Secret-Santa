export const EVENT_PARTICIPANT_DISPLAY_NAME = 'Event participant';

export const usableDisplayName = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed !== EVENT_PARTICIPANT_DISPLAY_NAME ? trimmed : undefined;
};

export const resolveParticipantDisplayName = (
  participantName: unknown,
  profileName: unknown,
): string => usableDisplayName(participantName)
  ?? usableDisplayName(profileName)
  ?? EVENT_PARTICIPANT_DISPLAY_NAME;
