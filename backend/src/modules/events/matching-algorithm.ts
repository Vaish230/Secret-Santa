import { randomInt } from 'node:crypto';

export const MAX_MATCHING_PARTICIPANTS = 200;
export const MAX_EXCLUSIONS = 2000;

export interface ExclusionPair {
  giverUserId: string;
  excludedUserId: string;
}

export interface GeneratedAssignment {
  giverUserId: string;
  recipientUserId: string;
}

export type MatchingFailureReason =
  | 'INSUFFICIENT_PARTICIPANTS'
  | 'TOO_MANY_PARTICIPANTS'
  | 'TOO_MANY_EXCLUSIONS'
  | 'DUPLICATE_PARTICIPANTS'
  | 'IMPOSSIBLE';

export type MatchingResult =
  | { ok: true; assignments: GeneratedAssignment[] }
  | { ok: false; reason: MatchingFailureReason; message: string };

const shuffleInPlace = <T>(items: T[]): T[] => {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = items[i] as T;
    items[i] = items[j] as T;
    items[j] = tmp;
  }
  return items;
};

const edgeKey = (giver: string, recipient: string) => `${giver}\u0000${recipient}`;

/**
 * Exact polynomial-time Secret Santa solver using randomized Hopcroft-Karp
 * maximum bipartite matching. Guarantees every participant gives once,
 * receives once, never matches themselves, and obeys all exclusions.
 * Returns IMPOSSIBLE with zero false negatives when no valid bijection exists.
 */
export const solveSecretSantaMatching = (
  participantIds: readonly string[],
  exclusions: readonly ExclusionPair[],
): MatchingResult => {
  const n = participantIds.length;
  if (n < 2) {
    return {
      ok: false,
      reason: 'INSUFFICIENT_PARTICIPANTS',
      message: 'At least 2 joined participants are required to generate matching.',
    };
  }
  if (n > MAX_MATCHING_PARTICIPANTS) {
    return {
      ok: false,
      reason: 'TOO_MANY_PARTICIPANTS',
      message: `Matching supports up to ${MAX_MATCHING_PARTICIPANTS} participants per event.`,
    };
  }
  if (exclusions.length > MAX_EXCLUSIONS) {
    return {
      ok: false,
      reason: 'TOO_MANY_EXCLUSIONS',
      message: `Matching supports up to ${MAX_EXCLUSIONS} exclusions per event.`,
    };
  }

  const indexById = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const id = participantIds[i] as string;
    if (indexById.has(id)) {
      return {
        ok: false,
        reason: 'DUPLICATE_PARTICIPANTS',
        message: 'Participant roster contains duplicate entries.',
      };
    }
    indexById.set(id, i);
  }

  const forbidden = new Set<string>();
  for (const exclusion of exclusions) {
    if (
      exclusion.giverUserId !== exclusion.excludedUserId &&
      indexById.has(exclusion.giverUserId) &&
      indexById.has(exclusion.excludedUserId)
    ) {
      forbidden.add(edgeKey(exclusion.giverUserId, exclusion.excludedUserId));
    }
  }

  // Build adjacency lists (excluding self-edges and forbidden edges) and in-degree counts.
  const adjacency: number[][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);
  for (let giver = 0; giver < n; giver += 1) {
    const giverId = participantIds[giver] as string;
    const list = adjacency[giver] as number[];
    for (let recipient = 0; recipient < n; recipient += 1) {
      if (giver === recipient) continue;
      const recipientId = participantIds[recipient] as string;
      if (forbidden.has(edgeKey(giverId, recipientId))) continue;
      list.push(recipient);
      inDegree[recipient] = (inDegree[recipient] ?? 0) + 1;
    }
    if (list.length === 0) {
      return {
        ok: false,
        reason: 'IMPOSSIBLE',
        message: 'Current restrictions leave at least one participant with no allowed recipient.',
      };
    }
    shuffleInPlace(list);
  }

  for (let recipient = 0; recipient < n; recipient += 1) {
    if ((inDegree[recipient] ?? 0) === 0) {
      return {
        ok: false,
        reason: 'IMPOSSIBLE',
        message: 'Current restrictions leave at least one participant with no allowed Secret Santa.',
      };
    }
  }

  const giverOrder = shuffleInPlace(Array.from({ length: n }, (_, index) => index));
  const matchLeft = new Int32Array(n).fill(-1);
  const matchRight = new Int32Array(n).fill(-1);
  let matched = 0;

  // Randomized greedy initial matching for entropy before augmenting paths.
  for (const u of giverOrder) {
    for (const v of adjacency[u] as number[]) {
      if (matchRight[v] === -1) {
        matchLeft[u] = v;
        matchRight[v] = u;
        matched += 1;
        break;
      }
    }
  }

  // Hopcroft-Karp layered BFS + DFS to augment to a maximum matching in O(sqrt(V) * E).
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);

  const bfs = (): boolean => {
    let head = 0;
    let tail = 0;
    let foundAugmenting = false;
    for (const u of giverOrder) {
      if (matchLeft[u] === -1) {
        dist[u] = 0;
        queue[tail] = u;
        tail += 1;
      } else {
        dist[u] = -1;
      }
    }
    while (head < tail) {
      const u = queue[head] as number;
      head += 1;
      const nextDist = (dist[u] as number) + 1;
      for (const v of adjacency[u] as number[]) {
        const pairedLeft = matchRight[v] as number;
        if (pairedLeft === -1) {
          foundAugmenting = true;
        } else if (dist[pairedLeft] === -1) {
          dist[pairedLeft] = nextDist;
          queue[tail] = pairedLeft;
          tail += 1;
        }
      }
    }
    return foundAugmenting;
  };

  const dfs = (u: number): boolean => {
    const nextDist = (dist[u] as number) + 1;
    for (const v of adjacency[u] as number[]) {
      const pairedLeft = matchRight[v] as number;
      if (pairedLeft === -1 || (dist[pairedLeft] === nextDist && dfs(pairedLeft))) {
        matchLeft[u] = v;
        matchRight[v] = u;
        return true;
      }
    }
    dist[u] = -1;
    return false;
  };

  while (matched < n && bfs()) {
    for (const u of giverOrder) {
      if (matchLeft[u] === -1 && dfs(u)) {
        matched += 1;
      }
    }
  }

  if (matched !== n) {
    return {
      ok: false,
      reason: 'IMPOSSIBLE',
      message: 'No valid Secret Santa matching satisfies all current restrictions.',
    };
  }

  // Final defensive verification of bijection, no self-match, and exclusions.
  const seenRecipients = new Set<number>();
  const assignments: GeneratedAssignment[] = [];
  for (let u = 0; u < n; u += 1) {
    const v = matchLeft[u] as number;
    if (v < 0 || v >= n || u === v || seenRecipients.has(v)) {
      return {
        ok: false,
        reason: 'IMPOSSIBLE',
        message: 'No valid Secret Santa matching satisfies all current restrictions.',
      };
    }
    const giverUserId = participantIds[u] as string;
    const recipientUserId = participantIds[v] as string;
    if (forbidden.has(edgeKey(giverUserId, recipientUserId))) {
      return {
        ok: false,
        reason: 'IMPOSSIBLE',
        message: 'No valid Secret Santa matching satisfies all current restrictions.',
      };
    }
    seenRecipients.add(v);
    assignments.push({ giverUserId, recipientUserId });
  }

  return { ok: true, assignments };
};
