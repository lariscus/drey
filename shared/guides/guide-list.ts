import type { GuideEntry } from '../plugin-api';

/** A guide's id: it stands in the prompt and in the tool's argument. */
export const GUIDE_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** The id that names no guide but answers with all of them. */
export const GUIDE_LIST_ID = 'list';

/** Longest line of one guide in the list, its id not counted. */
export const GUIDE_WHEN_MAX_CHARS = 120;

/** Longest list in a prompt, the line about the rest included: it is sent with every question. */
export const GUIDE_LIST_MAX_CHARS = 1_200;

const REST = `- more: guide_read with the id "${GUIDE_LIST_ID}" names them all`;

/** `when` as one line of the list. */
export function whenLine(when: string): string {
  const line = when.replace(/\s+/g, ' ').trim();
  return line.length <= GUIDE_WHEN_MAX_CHARS ? line : `${line.slice(0, GUIDE_WHEN_MAX_CHARS - 1).trimEnd()}…`;
}

/** The list for a prompt, a line for each guide in the order given; what does not fit is named as the rest. */
export function guideLines(guides: readonly GuideEntry[], maxChars = GUIDE_LIST_MAX_CHARS): string {
  const lines = guides.map(({ id, when }) => `- ${id}: ${whenLine(when)}`);
  const whole = lines.join('\n');
  if (whole.length <= maxChars) {
    return whole;
  }
  const kept: string[] = [];
  let left = maxChars - REST.length;
  for (const line of lines) {
    left -= line.length + 1;
    if (left < 0) {
      break;
    }
    kept.push(line);
  }
  return [...kept, REST].join('\n');
}
