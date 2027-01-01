/**
 * What a skill's file says (`specs/frontmatter-schema.md`): its name, the line that says for which requests it is used,
 * and the text the model gets. Two forms lie in the prompts folder: a skill, `<slug>/SKILL.md` with `name:` and
 * `description:` in its frontmatter, and a prompt file, `# Title`, `> Description` and the text below. Pure.
 *
 * `allowed-tools` and whatever else the frontmatter holds is never looked at: a skill gives no rights.
 */
import { parseDocument } from 'yaml';
import { frontmatterBlock } from '../frontmatter-end';
import type { SkillFile } from './skill-record';

export const SKILL_FILE = 'SKILL.md';

/** `skill`: a folder with `SKILL.md`. `prompt`: any other Markdown file of the prompts folder. */
export type SkillKind = 'skill' | 'prompt';

export interface SkillText {
  /** The first heading, else the frontmatter's `name:`, else the folder's or the file's name. */
  readonly name: string;
  /** For which requests it is used, on one line; '' when the file says nothing. */
  readonly line: string;
  /** What the model gets. */
  readonly body: string;
}

/** The text as it is compared: neither a byte order mark nor the line ends make a difference. */
export const comparableText = (text: string): string => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

export const sameSkillText = (a: string, b: string): boolean => comparableText(a) === comparableText(b);

/** Whether the files beside two texts are the same ones with the same texts. */
export function sameSkillFiles(a: readonly SkillFile[] = [], b: readonly SkillFile[] = []): boolean {
  const before = new Map(a.map(({ path, text }) => [path, text]));
  return a.length === b.length && b.every(({ path, text }) => before.has(path) && sameSkillText(before.get(path)!, text));
}

/** One line of plain text: no break, no control or direction character. */
export const onOneLine = (text: string): string =>
  text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * What a model gets of a text: without the signs no view shows, so that nothing goes along that he could not see. What
 * joins an emoji or a letter stays; three such joiners in a row join nothing.
 */
export const givenText = (text: string): string => text.replace(/[\u00ad\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0e\ufeff\u{e0000}-\u{e01ef}]|[\u200c\u200d\ufe0f]{3,}/gu, '');

/** What the rendered views leave out or show in another form: HTML and comments, a folded callout, where a link goes, a definition, a diagram's or a formula's source, the words behind a code fence's language. */
const HIDDEN = [/<[a-z!/?]/i, /%%/, /^\s*>\s*\[![^\]\n]*\]-/m, /\]\(/, /\[\[[^\]\n]*\|/, /^\s*(?:>\s*)*\[[^\]\n]+\]:/m, /^\s*(?:>\s*)*(?:`{3,}|~{3,})\s*(?:mermaid|plantuml|puml|svg|math|drawio)\b/im, /^\s*(?:>\s*)*(?:`{3,}|~{3,})[ \t]*[^\s`]+[ \t]+\S/m, /\$\$/];

/** Whether a rendered view may leave something of `text` out, so that only its source shows him all of it. */
export const hidesText = (text: string): boolean => HIDDEN.some((part) => part.test(text));

/** `text` in at most `max` characters, the cut shown. */
export const cutLine = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}\u2026`);

/** What the file at `path` is, judged by its path below the prompts folder `dir`; null: it is no file of that folder. */
export function skillKindOf(path: string, dir: string): SkillKind | null {
  const [at, base] = [path.toLowerCase(), `${dir.toLowerCase()}/`];
  if (!at.startsWith(base) || !at.endsWith('.md')) {
    return null;
  }
  const parts = at.slice(base.length).split('/');
  return parts.length === 2 && parts[1] === SKILL_FILE.toLowerCase() ? 'skill' : 'prompt';
}

/** The skills and prompts among `paths`; what lies beside a `SKILL.md` belongs to that skill and is neither. */
export function skillFilesIn(paths: readonly string[], dir: string): readonly { readonly path: string; readonly kind: SkillKind }[] {
  const files = paths.flatMap((path) => {
    const kind = skillKindOf(path, dir);
    return kind === null ? [] : [{ path, kind }];
  });
  const folders = files.filter(({ kind }) => kind === 'skill').map(({ path }) => folderOf(path).toLowerCase());
  return files.filter(({ path, kind }) => kind === 'skill' || !folders.some((folder) => path.toLowerCase().startsWith(folder)));
}

export function parseSkill(path: string, text: string): SkillText {
  return path.slice(path.lastIndexOf('/') + 1).toLowerCase() === SKILL_FILE.toLowerCase() ? parseSkillFile(path, text) : parsePrompt(path, text);
}

function parseSkillFile(path: string, raw: string): SkillText {
  const text = comparableText(raw);
  const block = frontmatterBlock(text);
  const head = block === null ? {} : mapOf(block.yaml);
  const body = text.slice(block?.end ?? 0).trim();
  const heading = /^# +(.+)$/m.exec(body)?.[1] ?? '';
  const folder = folderOf(path).split('/').slice(-2)[0] ?? '';
  return { name: [heading, textOf(head['name']), folder].map(onOneLine).find((name) => name !== '') ?? SKILL_FILE, line: onOneLine(textOf(head['description'])), body };
}

/** The form of the prompt files; blank lines between the parts do not matter, and the text below is kept as it stands. */
export function parsePrompt(path: string, raw: string): SkillText {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  let index = 0;
  const take = (mark: string): string | null => {
    while (index < lines.length && lines[index]!.trim() === '') {
      index++;
    }
    return index < lines.length && lines[index]!.startsWith(mark) ? lines[index++]!.slice(mark.length).trim() : null;
  };
  const name = take('# ') ?? path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  const line = take('> ') ?? '';
  return { name, line, body: lines.slice(index).join('\n').replace(/^\n+/, '').replace(/\s+$/, '') };
}

/** The folder of `path` with its closing slash. */
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1);

const textOf = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

function mapOf(yaml: string): Record<string, unknown> {
  const doc = parseDocument(yaml);
  const value: unknown = doc.errors.length > 0 ? null : doc.toJS();
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
