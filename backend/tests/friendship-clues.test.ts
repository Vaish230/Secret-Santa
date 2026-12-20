import { describe, expect, it } from 'vitest';
import { generateFriendshipClues } from '../src/modules/events/friendship-clues';

describe('automatic friendship clue selection', () => {
  const common = {
    subjectUserId: 'giver-sub',
    consentToBeDescribed: true,
    participantNames: ['Giver Name', 'Source Name', 'Recipient Name'],
    participantIds: ['giver-sub', 'source-sub', 'recipient-sub'],
  };

  it('uses only explicitly consented observations about the actual giver and hides source identities', () => {
    const clues = generateFriendshipClues({
      ...common,
      observations: [
        { sourceUserId: 'giver-sub', consentToUseAsClue: true, answers: { funnyHabit: 'self submitted detail' } },
        { sourceUserId: 'source-sub', consentToUseAsClue: false, answers: { funnyHabit: 'unconsented detail' } },
        { sourceUserId: 'recipient-sub', consentToUseAsClue: true, answers: { funnyHabit: 'does a tiny victory dance' } },
      ],
    });
    expect(clues).toEqual(['Friends have noticed a harmless, funny habit: does a tiny victory dance.']);
    expect(JSON.stringify(clues)).not.toMatch(/source-sub|giver-sub|recipient-sub|Source Name|Giver Name/i);
  });

  it('requires the described person to consent and produces no fabricated fallback clues', () => {
    expect(generateFriendshipClues({ ...common, consentToBeDescribed: false, observations: [{ sourceUserId: 'source-sub', consentToUseAsClue: true, answers: { insideJoke: 'a real joke' } }] })).toEqual([]);
    expect(generateFriendshipClues({ ...common, observations: [] })).toEqual([]);
  });

  it('deduplicates matching observations and omits contradictory answers', () => {
    const clues = generateFriendshipClues({
      ...common,
      observations: [
        { sourceUserId: 'source-sub', consentToUseAsClue: true, answers: { funnyHabit: 'always brings board games', insideJoke: 'teaches the dog chess' } },
        { sourceUserId: 'recipient-sub', consentToUseAsClue: true, answers: { funnyHabit: 'Always brings board games.', insideJoke: 'has a secret karaoke career' } },
      ],
    });
    expect(clues).toEqual(['Friends have noticed a harmless, funny habit: Always brings board games.']);
  });

  it('filters direct names, private contact details, and sensitive topics', () => {
    const clues = generateFriendshipClues({
      ...common,
      observations: [{ sourceUserId: 'source-sub', consentToUseAsClue: true, answers: {
        funnyHabit: 'Giver Name always brings snacks', memorableMoment: 'shares a diagnosis with friends', insideJoke: 'email source@example.com', groupAssociation: 'loves board games',
      } }],
    });
    expect(clues).toEqual(['Friends often associate this person with: loves board games.']);
  });

  it('limits output to a small number of distinct clues', () => {
    const clues = generateFriendshipClues({
      ...common,
      observations: [{ sourceUserId: 'source-sub', consentToUseAsClue: true, answers: {
        funnyHabit: 'does a small dance', memorableMoment: 'won the picnic quiz', insideJoke: 'calls the kettle the captain', groupAssociation: 'collects bright socks',
      } }],
    });
    expect(clues).toHaveLength(3);
    expect(new Set(clues).size).toBe(clues.length);
  });
});
