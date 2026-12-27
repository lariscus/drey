/** The file of a new skill: its folder's name, made from the skill's, and the text in the form `SKILL.md` has. Pure. */
import { stringify } from 'yaml';
import { frontmatterBlock } from '../frontmatter-end';
import { comparableText, onOneLine } from './skill-text';

const LETTERS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
/** Names Windows keeps for devices. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/** `Holiday planning` is `holiday-planning`. */
export function skillSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => LETTERS[letter]!)
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, (between) => (/^[\u0300-\u036f]+$/.test(between) ? '' : '-'))
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'skill' : RESERVED.test(slug) ? `skill-${slug}` : slug;
}

/** The whole file; a frontmatter or a heading the given text already begins with is not doubled. */
export function newSkillText(skill: { readonly name: string; readonly line: string; readonly body: string }): string {
  const given = comparableText(skill.body);
  const body = given.slice(frontmatterBlock(given)?.end ?? 0).trim().replace(/^# +.*(\n|$)/, '').trim();
  const head = stringify({ name: skillSlug(skill.name), description: onOneLine(skill.line) }, { lineWidth: 0 });
  return `---\n${head}---\n\n# ${onOneLine(skill.name)}\n\n${body}\n`;
}
