/**
 * D-321 (owner 2026-12-17: for every crew run): the deny list in the literal forms a harness's own rules take. A
 * harness matches its rules itself (Claude Code by gitignore patterns, OpenCode by wildcards, a rule on a command's
 * text), so the patterns of `built-in-deny.ts` and a workspace's `deny:` are handed over spelled out: every `{a,b}`
 * group expanded, lower case, `/`-separated. Nothing here decides anything a reader asks: that stays the one
 * `ReadGate`; these are the same patterns, written for another matcher.
 */
import { BUILT_IN_CREDENTIAL_FOLDERS, BUILT_IN_DENIED_SECRET_NAMES, BUILT_IN_DENIED_SECRETS } from './built-in-deny';
import { expandBraces } from './glob-match';

/** A pattern's forms: matched at any depth (no `/` inside) or from the folder's root, each `{…}` spelled out. */
export interface RunDenyForms {
  readonly rooted: boolean;
  readonly forms: readonly string[];
}

/** Forms of one pattern, at most: past this a pattern is too broad to hand to a harness as rules. */
export const RUN_DENY_FORMS_MAX = 256;

/** Every form of a pattern's segments, the product of its `{…}` groups; null past {@link RUN_DENY_FORMS_MAX}. */
function spelledOut(body: string): string[] | null {
  let forms: string[] = [''];
  for (const segment of body.split('/')) {
    const alternatives = expandBraces(segment.replace(/\*{3,}/g, '**'));
    forms = forms.flatMap((head) => alternatives.map((alternative) => (head === '' ? alternative : `${head}/${alternative}`)));
    if (forms.length > RUN_DENY_FORMS_MAX) {
      return null;
    }
  }
  return forms;
}

/** A file's form and that of its comment files (`plan.md.review.yaml`, `.review-orphan.yaml`), which quote its text. */
function withComments(form: string): string[] {
  const name = form.slice(form.lastIndexOf('/') + 1);
  return name.endsWith('*') || !name.slice(1).includes('.') ? [form] : [form, `${form}.review*`];
}

/** The forms of one accepted pattern (`readDenyPattern`'s plain form) with the comment files; null when it spells too many. */
export function runDenyFormsOf(pattern: string): RunDenyForms | null {
  const own = ownFormsOf(pattern);
  return own === null ? null : { ...own, forms: own.forms.flatMap(withComments) };
}

function ownFormsOf(pattern: string): RunDenyForms | null {
  const lower = pattern.trim().toLowerCase().replace(/\\/g, '/');
  const rooted = lower.startsWith('/') || lower.replace(/\/$/, '').includes('/');
  const forms = spelledOut(lower.replace(/^\//, '').replace(/\/$/, ''));
  return forms === null ? null : { rooted, forms: [...new Set(forms)] };
}

function namesOf(patterns: readonly string[]): string[] {
  return [...new Set(patterns.flatMap((pattern) => ownFormsOf(pattern)?.forms ?? []))];
}

/** The built-in names closed to every crew run at any depth: the secret files and the credential folders. */
export const RUN_DENY_NAMES: readonly string[] = namesOf([...BUILT_IN_DENIED_SECRETS, ...BUILT_IN_CREDENTIAL_FOLDERS]);

/** The names closed unless the file is source code (`credentials.md`, not `credentials.ts`; `SOURCE_CODE_EXTENSIONS`). */
export const RUN_DENY_UNLESS_SOURCE: readonly string[] = namesOf(BUILT_IN_DENIED_SECRET_NAMES);
