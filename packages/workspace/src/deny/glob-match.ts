/**
 * How a deny pattern matches (req-676): by path segment, without regular expressions, so no pattern a
 * workspace writes can make a match backtrack for long. A name glob (`*`, `?`) is matched with the
 * two-pointer wildcard walk (time ≈ name × glob); `**` segments with a table over (pattern segment,
 * path segment). Everything is compared lower-cased — the lists read case-insensitively.
 */

/** Tests a path already split into lower-cased segments (no empty or `.` parts). */
export type SegmentMatcher = (segments: readonly string[]) => boolean;

/** Whether `name` matches the glob `glob` (`*` any run, `?` one character; no `/` in either). */
export function nameMatches(glob: string, name: string): boolean {
  let g = 0;
  let n = 0;
  let star = -1;
  let resume = 0;
  while (n < name.length) {
    if (g < glob.length && (glob[g] === '?' || glob[g] === name[n])) {
      g++;
      n++;
    } else if (g < glob.length && glob[g] === '*') {
      star = g++;
      resume = n;
    } else if (star >= 0) {
      g = star + 1;
      n = ++resume;
    } else {
      return false;
    }
  }
  while (g < glob.length && glob[g] === '*') {
    g++;
  }
  return g === glob.length;
}

/** Every literal form of a segment's `{a,b}` groups (already checked: balanced, not nested). */
export function expandBraces(segment: string): string[] {
  const open = segment.indexOf('{');
  if (open < 0) {
    return [segment];
  }
  const close = segment.indexOf('}', open);
  const head = segment.slice(0, open);
  const tails = expandBraces(segment.slice(close + 1));
  return segment
    .slice(open + 1, close)
    .split(',')
    .flatMap((alternative) => tails.map((tail) => `${head}${alternative}${tail}`));
}

/** One pattern segment: `**`, or the globs its braces expand to (any `**` inside a name reads as `*`). */
type Part = { readonly any: true } | { readonly any: false; readonly globs: readonly string[] };

function partOf(segment: string): Part {
  return segment === '**' ? { any: true } : { any: false, globs: expandBraces(segment.replace(/\*+/g, '*')) };
}

const segmentMatches = (part: Part, name: string): boolean => part.any || part.globs.some((glob) => nameMatches(glob, name));

/** Whether the parts match a prefix of the segments (a matched folder denies what is in it). */
function prefixMatches(parts: readonly Part[], segments: readonly string[]): boolean {
  // reach[j] = the first i parts can match exactly segments[0..j).
  let reach: boolean[] = segments.map(() => false).concat(false);
  reach[0] = true;
  for (const part of parts) {
    const next: boolean[] = reach.map(() => false);
    for (let j = 0; j <= segments.length; j++) {
      if (!reach[j]) {
        continue;
      }
      if (part.any) {
        for (let k = j; k <= segments.length; k++) {
          next[k] = true;
        }
        break;
      }
      if (j < segments.length && segmentMatches(part, segments[j]!)) {
        next[j + 1] = true;
      }
    }
    reach = next;
  }
  return reach.some((hit, j) => hit && j > 0);
}

/**
 * The matcher of a pattern already accepted by `readDenyPattern`: without a `/` inside it matches any
 * one segment (a file or a folder name at any depth); with one, a prefix of the path from the root.
 */
export function compileGlob(pattern: string): SegmentMatcher {
  const lower = pattern.toLowerCase();
  const anchored = lower.startsWith('/') || lower.replace(/\/$/, '').includes('/');
  const parts = lower.replace(/^\//, '').replace(/\/$/, '').split('/').map(partOf);
  if (!anchored) {
    const only = parts[0]!;
    return (segments) => only.any || segments.some((name) => segmentMatches(only, name));
  }
  return (segments) => prefixMatches(parts, segments);
}
