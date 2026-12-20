import type { FriendshipObservationAnswers } from '@sss/shared';

export interface EligibleFriendshipObservation {
  sourceUserId: string;
  answers: FriendshipObservationAnswers;
  consentToUseAsClue: boolean;
}

const fields: Array<{ key: keyof FriendshipObservationAnswers; prefix: string; limit: number }> = [
  { key: 'funnyHabit', prefix: 'Friends have noticed a harmless, funny habit: ', limit: 240 },
  { key: 'memorableMoment', prefix: 'A light-hearted group memory involved: ', limit: 400 },
  { key: 'insideJoke', prefix: 'An inside joke is connected to: ', limit: 240 },
  { key: 'groupAssociation', prefix: 'Friends often associate this person with: ', limit: 240 },
];

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');
const comparisonKey = (value: string) => normalize(value).toLocaleLowerCase().replace(/[.!?]+$/g, '');
const hasSensitiveOrIdentifyingText = (value: string, participantNames: string[], participantIds: string[]) => {
  const lower = value.toLocaleLowerCase();
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(value) || /https?:\/\//i.test(value) || /\b(?:diagnos\w*|depress\w*|anxiety|trauma\w*|abuse\w*|assault\w*|addict\w*|overdose|pregnan\w*|sexual\w*|religion|politic\w*|immigration|debt|bankruptcy|criminal|self[- ]harm|suicid\w*|illness|disease|medication|hospital)\b/i.test(value)) return true;
  return [...participantNames, ...participantIds].some((identity) => identity.length >= 3 && lower.includes(identity.toLocaleLowerCase()));
};

/** Deterministic conservative selection. Conflicting versions of a fact are omitted. */
export const generateFriendshipClues = (input: {
  subjectUserId: string;
  consentToBeDescribed: boolean;
  observations: EligibleFriendshipObservation[];
  participantNames: string[];
  participantIds: string[];
  maxClues?: number;
}) => {
  if (!input.consentToBeDescribed) return [];
  const eligible = input.observations.filter((observation) => observation.sourceUserId !== input.subjectUserId && observation.consentToUseAsClue);
  const clues: string[] = [];
  const used = new Set<string>();
  for (const field of fields) {
    if (clues.length >= (input.maxClues ?? 3)) break;
    const values = eligible.flatMap((observation) => {
      const raw = observation.answers[field.key];
      if (typeof raw !== 'string') return [];
      const answer = normalize(raw);
      if (!answer || answer.length > field.limit || hasSensitiveOrIdentifyingText(answer, input.participantNames, input.participantIds)) return [];
      return [answer];
    });
    const distinct = new Map(values.map((value) => [comparisonKey(value), value]));
    if (distinct.size !== 1) continue;
    const [answer] = distinct.values();
    if (!answer) continue;
    const clue = `${field.prefix}${answer.replace(/[.!?]+$/g, '')}.`;
    const key = comparisonKey(clue);
    if (used.has(key)) continue;
    used.add(key);
    clues.push(clue);
  }
  return clues;
};
