import type { FriendshipObservationAnswers } from '@sss/shared';

export interface EligibleFriendshipObservation {
  sourceUserId: string;
  answers: FriendshipObservationAnswers;
  consentToUseAsClue: boolean;
}

const fields: Array<{ key: keyof FriendshipObservationAnswers; limit: number }> = [
  { key: 'funnyHabit', limit: 240 },
  { key: 'memorableMoment', limit: 400 },
  { key: 'insideJoke', limit: 240 },
  { key: 'groupAssociation', limit: 240 },
];

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');
const comparisonKey = (value: string) => normalize(value).toLocaleLowerCase().replace(/[.!?]+$/g, '');
const nonInformative = /^(?:nothing|none|no(?:thing)? to (?:think of|share|add)|no idea|n\/a|na|not sure|skip|prefer not to say|unknown|)$/i;
const variantFor = (value: string) => Array.from(value).reduce((sum, character) => sum + character.charCodeAt(0), 0) % 2;
const transform = (key: keyof FriendshipObservationAnswers, answer: string): string | undefined => {
  const clean = answer.replace(/[.!?]+$/g, '').trim();
  if (nonInformative.test(clean)) return undefined;
  if (key === 'funnyHabit') {
    if (/^(?:his|her|their)\s+(?:constant|frequent|endless)\s+jokes$/i.test(clean)) return 'A steady stream of jokes is part of the routine.';
    if (/^(?:cracks|makes)\s+(?:constant|frequent|endless)\s+jokes$/i.test(clean)) return 'A steady stream of jokes is part of the routine.';
    const after = clean.match(/^does\s+(?:a|an)\s+(.+?)\s+after\s+(.+)$/i);
    if (after) {
      const article = /^[aeiou]/i.test(after[1] ?? '') ? 'An' : 'A';
      return variantFor(clean) === 0
        ? `After ${after[2]}, ${article.toLocaleLowerCase()} ${after[1]} tends to appear.`
        : `${article} ${after[1]} often follows ${after[2]}.`;
    }
    const brings = clean.match(/^(?:always\s+)?brings\s+(.+)$/i);
    if (brings) return `${brings[1]} tend to be a recurring plus-one.`;
    const habit = clean.match(/^(?:often\s+)?(?:starts|begins)\s+(.+)$/i);
    if (habit) return `A familiar routine starts with ${habit[1]}.`;
    return undefined;
  }
  if (key === 'memorableMoment') {
    const trip = clean.match(/^(?:a\s+)?(trip|visit)\s+to\s+(.+)$/i);
    if (trip) return variantFor(clean) === 0
      ? `A remembered ${trip[1]} leads back to ${trip[2]}.`
      : `A remembered ${trip[1]} points toward ${trip[2]}.`;
    const activity = clean.match(/^(?:we\s+)?(?:once\s+)?(?:played|built|made|visited|watched)\s+(.+)$/i);
    if (activity) return `A shared memory includes ${activity[1]}.`;
    return undefined;
  }
  if (key === 'insideJoke') {
    const nickname = clean.match(/^calls?\s+(.+?)\s+(?:the\s+)?(.+)$/i);
    if (nickname) return `A familiar nickname gives ${nickname[1]} the title “${nickname[2]}”.`;
    return undefined;
  }
  const favorite = clean.match(/^(?:loves?|is known for loving)\s+(.+)$/i);
  if (favorite) return variantFor(clean) === 0
    ? `A fondness for ${favorite[1]} is part of the picture.`
    : `A fondness for ${favorite[1]} often comes up.`;
  const association = clean.match(/^(?:always has|often brings)\s+(.+)$/i);
  if (association) return `${association[1]} often makes an appearance.`;
  return undefined;
};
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
      if (!answer || answer.length > field.limit) return [];
      return [answer];
    });
    const distinct = new Map(values.map((answer) => [comparisonKey(answer), answer]));
    if (distinct.size !== 1) continue;
    const [answer] = distinct.values();
    if (!answer) continue;
    if (hasSensitiveOrIdentifyingText(answer, input.participantNames, input.participantIds)) continue;
    const clue = transform(field.key, answer);
    if (!clue) continue;
    const key = comparisonKey(clue);
    if (used.has(key)) continue;
    used.add(key);
    clues.push(clue);
  }
  return clues;
};
