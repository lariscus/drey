/**
 * Where a note's review sidecar lives (MRSF §3.1, ADR-0113): beside the
 * note, the full file name plus `.review.yaml`. Drey reads only the
 * co-located form; a `.mrsf.yaml` with `sidecar_root` is not supported.
 */

export const REVIEW_SIDECAR_SUFFIX = '.review.yaml';

/** `notes/plan.md` -> `notes/plan.md.review.yaml`. */
export function reviewSidecarPathFor(notePath: string): string {
  return `${notePath}${REVIEW_SIDECAR_SUFFIX}`;
}

/**
 * Where a comment file goes when another file takes its name (a rename onto it, a new file): `plan.md` ->
 * `plan.md.review-orphan.yaml`, then `-2` and on. No comment file by name, so it shows in Files and nothing reads it.
 */
export function asideSidecarPathFor(notePath: string, n: number): string {
  return `${notePath}.review-orphan${n === 1 ? '' : `-${n}`}.yaml`;
}

/** What Windows drops or reads past at the end of a name: `plan.md.review.yaml.` is the same file. */
const TAIL = '[. ]*(?::[^/\\\\]*)?$';
const LIVE = new RegExp(`\\.review\\.(?:yaml|json)${TAIL}`, 'i');
const ANY = new RegExp(`\\.review(?:-orphan(?:-\\d+)?)?\\.(?:yaml|json)${TAIL}`, 'i');

/**
 * Whether a vault path is a review sidecar (`.review.yaml` or its JSON form), whatever file it stands beside: a
 * file's comments go with it to any name (`plan.md` -> `plan.txt`), so the name before the suffix decides nothing.
 */
export function isReviewSidecar(path: string): boolean {
  return LIVE.test(path);
}

/** {@link isReviewSidecar}, or one that was set aside ({@link asideSidecarPathFor}): what no tool writes as text. */
export function isCommentFile(path: string): boolean {
  return ANY.test(path);
}

/** The file whose comments lie at `path`, in any of the three forms; another path is answered as it is. */
export function commentedPathOf(path: string): string {
  let file = path;
  while (ANY.test(file)) {
    file = file.replace(ANY, '');
  }
  return file;
}

/** Whether a note can carry comments: a Markdown file. */
export function canCarryReview(path: string): boolean {
  return /\.md$/i.test(path);
}

/** A comment id (MRSF §6.1: collision-resistant, a UUID). */
export function newCommentId(): string {
  return globalThis.crypto.randomUUID();
}

/** The creation time as MRSF wants it: RFC 3339 with an offset. */
export function mrsfTimestamp(now: Date = new Date()): string {
  return now.toISOString();
}
