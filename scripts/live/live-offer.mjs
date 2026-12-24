/**
 * req-1012: the pure text work behind the offer and a reject — which heads are gated (the block gate's
 * note commit, `scripts/land-block-note.mjs`), which of them to offer, the titles of the merges between two builds,
 * and the tickets whose work a build carries (the crew's `Ticket:` trailer, req-658, and its
 * `Merge t/<id> (<id>)` subjects, `fleet/chain/commit-run.ts`). `live-git.mjs` runs the git commands.
 */

const RECORD = '\x1e';
const FIELD = '\x1f';

/** `git log --format` of the gate notes: short sha and subject. */
export const GATE_LOG_FORMAT = '%h%x1f%s%x1e';

/** `git log --format` of a build's commits: sha, subject, the Ticket trailers comma-joined. */
export const TICKET_LOG_FORMAT = '%h%x1f%s%x1f%(trailers:key=Ticket,valueonly,separator=%x2C)%x1e';

const GATE_SUBJECT = /^chore\(gate\): green on ([0-9a-f]{7,40})\s*$/;

const records = (log) =>
  log
    .split(RECORD)
    .map((record) => record.replace(/^\r?\n/, ''))
    .filter((record) => record.trim() !== '')
    .map((record) => record.split(FIELD));

/** The gated heads a log of note commits names, newest first. */
export function gatedHeads(log) {
  const heads = [];
  for (const [note, subject] of records(log)) {
    const match = GATE_SUBJECT.exec((subject ?? '').trim());
    if (match !== null) {
      heads.push({ head: match[1], note: note.trim(), milestones: [] });
    }
  }
  return heads;
}

/** Two shas of different lengths name the same commit when one starts with the other. */
export function sameSha(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a === '' || b === '') {
    return false;
  }
  return a.length <= b.length ? b.startsWith(a) : a.startsWith(b);
}

/** The newest gated head that is not rejected, or null when that is the current build itself (or there is none). */
export function firstCandidate(heads, { current, rejected }) {
  for (const head of heads) {
    if (current !== null && sameSha(head.head, current)) {
      return null;
    }
    if (!rejected.some((build) => sameSha(build, head.head))) {
      return head;
    }
  }
  return null;
}

/**
 * The offer: the newest gated head that is ahead of `current` and not rejected. Only the newest candidate counts:
 * when it is not ahead, nothing older is offered (it is behind, or it went another way — `live-git.mjs` tells which).
 */
export function pickOffer(heads, { current, rejected, isAhead }) {
  const head = firstCandidate(heads, { current, rejected });
  return head !== null && (current === null || isAhead(head.head)) ? head : null;
}

/** The titles of the merge commits a log of subjects (one per line) holds: the subject without its `Merge <branch>: `. */
export function mergeTitles(log) {
  return log
    .split(/\r?\n/)
    .map((subject) => subject.trim().replace(/^Merge \S+: /, ''))
    .filter(Boolean);
}

const CREW_MERGE = /^Merge t\/\S+ \(([^)\s]+)\)/;

/** The ticket ids of a build's commits, once each, in the log's order. */
export function ticketsOfLog(log) {
  const ids = [];
  const add = (id) => {
    const trimmed = id.trim();
    if (trimmed !== '' && !ids.includes(trimmed)) {
      ids.push(trimmed);
    }
  };
  for (const [, subject = '', trailers = ''] of records(log)) {
    const merge = CREW_MERGE.exec(subject.trim());
    if (merge !== null) {
      add(merge[1]);
    }
    trailers.split(',').forEach(add);
  }
  return ids;
}
