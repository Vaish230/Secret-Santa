import { describe, expect, it } from 'vitest';
import {
  MAX_MATCHING_PARTICIPANTS,
  solveSecretSantaMatching,
  type ExclusionPair,
} from '../src/modules/events/matching-algorithm';

const makeIds = (count: number) => Array.from({ length: count }, (_, i) => `user-${i + 1}`);

const assertValidMatching = (
  participantIds: string[],
  exclusions: ExclusionPair[],
  assignments: Array<{ giverUserId: string; recipientUserId: string }>,
) => {
  expect(assignments).toHaveLength(participantIds.length);
  const idSet = new Set(participantIds);
  const givers = new Set<string>();
  const recipients = new Set<string>();
  const forbidden = new Set(exclusions.map((item) => `${item.giverUserId}\u0000${item.excludedUserId}`));

  for (const pair of assignments) {
    expect(idSet.has(pair.giverUserId)).toBe(true);
    expect(idSet.has(pair.recipientUserId)).toBe(true);
    expect(pair.giverUserId).not.toBe(pair.recipientUserId);
    expect(forbidden.has(`${pair.giverUserId}\u0000${pair.recipientUserId}`)).toBe(false);
    givers.add(pair.giverUserId);
    recipients.add(pair.recipientUserId);
  }
  expect(givers.size).toBe(participantIds.length);
  expect(recipients.size).toBe(participantIds.length);
};

describe('Secret Santa matching algorithm', () => {
  it('rejects fewer than 2 participants, duplicates, and over-limit rosters', () => {
    expect(solveSecretSantaMatching([], [])).toMatchObject({ ok: false, reason: 'INSUFFICIENT_PARTICIPANTS' });
    expect(solveSecretSantaMatching(['a'], [])).toMatchObject({ ok: false, reason: 'INSUFFICIENT_PARTICIPANTS' });
    expect(solveSecretSantaMatching(['a', 'a'], [])).toMatchObject({ ok: false, reason: 'DUPLICATE_PARTICIPANTS' });
    expect(solveSecretSantaMatching(makeIds(MAX_MATCHING_PARTICIPANTS + 1), [])).toMatchObject({
      ok: false,
      reason: 'TOO_MANY_PARTICIPANTS',
    });
  });

  it('produces valid bijections for 2, 3 (directed), 4, 5, 10, and 50 participants with exclusions', () => {
    const two = makeIds(2);
    const twoResult = solveSecretSantaMatching(two, []);
    expect(twoResult.ok).toBe(true);
    if (twoResult.ok) assertValidMatching(two, [], twoResult.assignments);

    const three = makeIds(3);
    const threeDirected: ExclusionPair[] = [{ giverUserId: 'user-1', excludedUserId: 'user-2' }];
    const threeResult = solveSecretSantaMatching(three, threeDirected);
    expect(threeResult.ok).toBe(true);
    if (threeResult.ok) assertValidMatching(three, threeDirected, threeResult.assignments);

    for (const count of [4, 5, 10, 50]) {
      const ids = makeIds(count);
      const exclusions: ExclusionPair[] = [];
      for (let i = 0; i + 1 < ids.length; i += 2) {
        const a = ids[i] as string;
        const b = ids[i + 1] as string;
        exclusions.push({ giverUserId: a, excludedUserId: b }, { giverUserId: b, excludedUserId: a });
      }
      const result = solveSecretSantaMatching(ids, exclusions);
      expect(result.ok).toBe(true);
      if (result.ok) assertValidMatching(ids, exclusions, result.assignments);
    }
  });

  it('solves a unique forced cycle where almost every edge is excluded', () => {
    const ids = makeIds(8);
    const exclusions: ExclusionPair[] = [];
    for (let i = 0; i < ids.length; i += 1) {
      const next = (i + 1) % ids.length;
      for (let j = 0; j < ids.length; j += 1) {
        if (i !== j && j !== next) {
          exclusions.push({ giverUserId: ids[i] as string, excludedUserId: ids[j] as string });
        }
      }
    }
    const result = solveSecretSantaMatching(ids, exclusions);
    expect(result.ok).toBe(true);
    if (result.ok) {
      assertValidMatching(ids, exclusions, result.assignments);
      for (let i = 0; i < ids.length; i += 1) {
        expect(result.assignments[i]).toEqual({
          giverUserId: ids[i],
          recipientUserId: ids[(i + 1) % ids.length],
        });
      }
    }
  });

  it('detects impossible configurations including Hall-condition violations', () => {
    // 2 participants with one-way exclusion leaves no valid bijection.
    expect(solveSecretSantaMatching(['a', 'b'], [{ giverUserId: 'a', excludedUserId: 'b' }])).toMatchObject({
      ok: false,
      reason: 'IMPOSSIBLE',
    });

    // Zero allowed recipients for one giver.
    expect(solveSecretSantaMatching(['a', 'b', 'c'], [
      { giverUserId: 'a', excludedUserId: 'b' },
      { giverUserId: 'a', excludedUserId: 'c' },
    ])).toMatchObject({ ok: false, reason: 'IMPOSSIBLE' });

    // Hall violation: every participant has degree >= 1, yet {a, b, c} can only give to {d, e}.
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const hallExclusions: ExclusionPair[] = [];
    for (const giver of ['a', 'b', 'c']) {
      for (const target of ['a', 'b', 'c']) {
        if (giver !== target) hallExclusions.push({ giverUserId: giver, excludedUserId: target });
      }
    }
    expect(solveSecretSantaMatching(ids, hallExclusions)).toMatchObject({
      ok: false,
      reason: 'IMPOSSIBLE',
    });
  });

  it('solves 200 participants with dense structured exclusions quickly', () => {
    const ids = makeIds(MAX_MATCHING_PARTICIPANTS);
    const exclusions: ExclusionPair[] = [];
    // Partition into 20 departments of 10 and exclude all intra-department pairings (1800 directed exclusions).
    for (let group = 0; group < 20; group += 1) {
      for (let i = 0; i < 10; i += 1) {
        for (let j = 0; j < 10; j += 1) {
          if (i !== j) {
            exclusions.push({
              giverUserId: ids[group * 10 + i] as string,
              excludedUserId: ids[group * 10 + j] as string,
            });
          }
        }
      }
    }
    const start = Date.now();
    const result = solveSecretSantaMatching(ids, exclusions);
    const elapsedMs = Date.now() - start;
    expect(result.ok).toBe(true);
    expect(elapsedMs).toBeLessThan(1000);
    if (result.ok) assertValidMatching(ids, exclusions, result.assignments);
  });
});
