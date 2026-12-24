/**
 * Where a link's `#anchor` leads in a note: `[[Note#Snow depth]]` names the
 * heading by its text, a Markdown link often by the short form that GitHub
 * makes of it (`#snow-depth`). The text wins when both fit.
 */

/** The short form of a heading: small letters, no punctuation, a hyphen for each space. */
function shortForm(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** The headings of a note with their 1-based lines; a `#` line inside a code block is none. */
function headingsOf(text: string): { readonly line: number; readonly heading: string }[] {
  const found: { line: number; heading: string }[] = [];
  let fence: string | null = null;
  text.split('\n').forEach((content, index) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(content)?.[1];
    if (fence !== null) {
      if (mark?.startsWith(fence) === true && content.trim() === mark) {
        fence = null;
      }
      return;
    }
    if (mark !== undefined) {
      fence = mark;
      return;
    }
    const heading = /^#{1,6}[ \t]+(.*)$/.exec(content)?.[1].replace(/[ \t]+#*[ \t]*$/, '').trim();
    if (heading !== undefined && heading !== '') {
      found.push({ line: index + 1, heading });
    }
  });
  return found;
}

/** The 1-based line of the heading `anchor` names, whatever the case; null when the note has none. */
export function headingLine(text: string, anchor: string): number | null {
  const wanted = anchor.trim().toLowerCase();
  const headings = headingsOf(text);
  const named = headings.find(({ heading }) => heading.toLowerCase() === wanted);
  if (named !== undefined) {
    return named.line;
  }
  // The second heading of the same text is `#text-1`, the third `#text-2`.
  const times = new Map<string, number>();
  for (const { heading, line } of headings) {
    const short = shortForm(heading);
    const before = times.get(short) ?? 0;
    times.set(short, before + 1);
    if ((before === 0 ? short : `${short}-${before}`) === wanted) {
      return line;
    }
  }
  return null;
}
