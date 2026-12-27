/** A label of a drawing as plain text and back. draw.io keeps labels as HTML (`html=1`); nothing of it is ever put into a page. */
import { decodeEntities } from './xml-scan';

const NAMED: Readonly<Record<string, string>> = {
  nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', deg: '°', euro: '€', middot: '·', bull: '•', hellip: '…', ndash: '\u2013', mdash: '\u2014', rarr: '→', larr: '←', copy: '©', reg: '®', times: '×', shy: '',
};

interface Run {
  readonly from: number;
  readonly to: number;
}

/** Where the text between the tags of a label stands; the content of `<script>` and `<style>` is no text. */
function textRuns(html: string): Run[] {
  const runs: Run[] = [];
  const silentEnd = endsOfSilent(html);
  let at = 0;
  while (at < html.length) {
    const tag = nextTag(html, at);
    if (tag > at && html.slice(at, tag).trim() !== '') {
      runs.push({ from: at, to: tag });
    }
    if (tag === html.length) {
      break;
    }
    const silent = /^<(script|style)\b/i.exec(html.slice(tag, tag + 8))?.[1];
    const end = html.indexOf('>', silent === undefined ? tag : silentEnd(silent.toLowerCase(), tag));
    at = end === -1 ? html.length : end + 1;
  }
  return runs;
}

/** Where `<script>` or `<style>` closes after a place; that place itself when it never does. Each is searched once over the text. */
function endsOfSilent(html: string): (name: string, from: number) => number {
  const found = new Map<string, number>();
  return (name, from) => {
    let end = found.get(name) ?? -1;
    if (end < from) {
      const closing = new RegExp(`</${name}`, 'gi');
      closing.lastIndex = from;
      end = closing.exec(html)?.index ?? Infinity;
      found.set(name, end);
    }
    return end === Infinity ? from : end;
  };
}

/** A `<` opens a tag only before a letter, `/` or `!`: "a < b" is text. */
function nextTag(html: string, from: number): number {
  for (let at = html.indexOf('<', from); at !== -1; at = html.indexOf('<', at + 1)) {
    if (/[a-z/!]/i.test(html[at + 1] ?? '')) {
      return at;
    }
  }
  return html.length;
}

const isHtml = (style: ReadonlyMap<string, string>): boolean => style.get('html') === '1';

/** The label in one line. */
export function labelText(label: string, style: ReadonlyMap<string, string>): string {
  if (!isHtml(style)) {
    return label.replace(/\s+/g, ' ').trim();
  }
  let text = '';
  let at = 0;
  for (const run of textRuns(label)) {
    // Words of two lines or blocks stay apart; `<b>H</b>2` stays one word.
    const between = label.slice(at, run.from);
    text += (/<\/?(?:br|div|p|li|ul|ol|tr|td|th|table|h[1-6]|hr)\b/i.test(between) || /^\s+$/.test(between.replace(/<[^>]*>/g, '')) ? ' ' : '') + label.slice(run.from, run.to);
    at = run.to;
  }
  return decodeEntities(text, NAMED).replace(/\s+/g, ' ').trim();
}

/** `text` as this label is written: escaped, and inside the formatting around the old text where that was one piece. */
export function newLabel(old: string, text: string, style: ReadonlyMap<string, string>): string {
  if (!isHtml(style)) {
    return text;
  }
  const written = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  const runs = textRuns(old);
  return runs.length === 1 ? old.slice(0, runs[0]!.from) + written + old.slice(runs[0]!.to) : written;
}
