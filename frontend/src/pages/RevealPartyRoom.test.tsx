import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { RevealPartyRoundView } from '@sss/shared';
import { RevealedRound, RoundCard } from './RevealPartyRoom';

const currentRound: RevealPartyRoundView = {
  roundNumber: 1,
  totalRounds: 4,
  recipientName: 'Gift Recipient',
  giftDescription: 'A blue notebook',
  clues: ['It fits in a backpack'],
  guessCount: 2,
  eligibleGuessCount: 3,
  everyoneSubmitted: false,
};

describe('Reveal Party round presentation', () => {
  it('shows recipient, gift, clue, and guessing prompt without showing a giver', () => {
    const html = renderToStaticMarkup(createElement(RoundCard, { round: currentRound }));

    expect(html).toContain('Gift Recipient&#x27;s gift');
    expect(html).toContain('Who gave this gift to Gift Recipient?');
    expect(html).toContain('A blue notebook');
    expect(html).toContain('It fits in a backpack');
    expect(html).not.toContain('Giver:');
    expect(html).not.toContain('Your Secret Santa');
  });

  it('shows the giver only in the revealed-round presentation', () => {
    const html = renderToStaticMarkup(createElement(RevealedRound, {
      round: { ...currentRound, giverName: 'Actual Giver', guesses: [{ guesserName: 'Guessing Player', guessedName: 'Actual Giver', correct: true, pointsAwarded: 1 }] },
    }));

    expect(html).toContain('Giver: Actual Giver');
    expect(html).toContain('Guessing Player</strong> guessed Actual Giver');
    expect(html).toContain('+1 point');
  });

  it('labels the current timed stage and server countdown', () => {
    const html = renderToStaticMarkup(createElement(RoundCard, { round: { ...currentRound, stageNumber: 2, stagePhase: 'guess', secondsRemaining: 15 } }));
    expect(html).toContain('Stage 2 of 3');
    expect(html).toContain('Guess now');
    expect(html).toContain('15s');
  });
});
