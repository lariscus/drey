import { parseDocument } from 'yaml';
import { ARCHITECTURE_FACTS, LEVELS, ruleRefused, type ArchitectureFactId, type ArchitectureRule, type ChangeLevel } from '..';

/**
 * The owner's rules over the levels as a YAML file: a list `rules` whose entries have the keys `fact`, `where`, `level`,
 * `since`, `because` and, for a counted fact, `at-least`. An entry of its own beside the module: it carries `yaml`, which
 * window code must not get through the barrel.
 */
const ABOUT: readonly string[] = ['What the owner wants to be told of the architecture of this project, and what not.'];

export interface ReadRules {
  readonly rules: readonly ArchitectureRule[];
  /** The entries that do not count, each with its reason. */
  readonly refused: readonly string[];
}

const isFact = (value: unknown): value is ArchitectureFactId => (ARCHITECTURE_FACTS as readonly unknown[]).includes(value);
const isLevel = (value: unknown): value is ChangeLevel => (LEVELS as readonly unknown[]).includes(value);

/** The rules of a file. One that cannot be read is left out and said; a file that is no YAML throws. */
export function parseRules(text: string): ReadRules {
  const doc = parseDocument(text, { logLevel: 'silent' });
  if (doc.errors.length > 0) {
    throw new Error(doc.errors[0]?.message ?? 'no YAML');
  }
  const read = doc.toJS({ maxAliasCount: 0 }) as { readonly rules?: unknown } | null;
  const entries = read?.rules ?? [];
  if (!Array.isArray(entries)) {
    throw new Error('rules must be a list');
  }
  const rules: ArchitectureRule[] = [];
  const refused: string[] = [];
  entries.forEach((entry: unknown, i) => {
    const rule = ruleOf(entry);
    const problem = typeof rule === 'string' ? rule : ruleRefused(rule);
    if (problem === null && typeof rule !== 'string') {
      rules.push(rule);
    } else {
      refused.push(`rule ${i + 1}: ${String(problem)}`);
    }
  });
  return { rules, refused };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const textOf = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
const isCount = (value: unknown): boolean => value === undefined || (Number.isInteger(value) && Number(value) > 0);

/** One entry as a rule, or why it is none. */
export function ruleOf(entry: unknown): ArchitectureRule | string {
  if (typeof entry !== 'object' || entry === null) {
    return 'no rule';
  }
  const { fact, where, level, since, because, 'at-least': atLeast } = entry as Record<string, unknown>;
  if (!isFact(fact)) {
    return `unknown fact ${String(fact)}`;
  }
  if (!isLevel(level)) {
    return `unknown level ${String(level)}`;
  }
  if (typeof where !== 'string' || where.trim() === '') {
    return 'where is missing';
  }
  if (!DAY.test(textOf(since))) {
    return 'since must be a day like 2026-12-24';
  }
  if (!isCount(atLeast)) {
    return 'at-least must be a whole number';
  }
  return { fact, where: where.trim(), level, since: textOf(since), because: textOf(because), ...(atLeast === undefined ? {} : { atLeast: Number(atLeast) }) };
}

/** The file for these rules. `about` stands above them as a comment, one line each. */
export function rulesText(rules: readonly ArchitectureRule[], about: readonly string[] = ABOUT): string {
  const entries = rules.flatMap((rule) => [
    `  - fact: ${rule.fact}`,
    `    where: ${yamlValue(rule.where)}`,
    `    level: ${rule.level}`,
    ...(rule.atLeast === undefined ? [] : [`    at-least: ${rule.atLeast}`]),
    `    since: ${rule.since}`,
    `    because: ${yamlValue(rule.because)}`,
  ]);
  return [...about.map((line) => `# ${oneLine(line)}`), ...(entries.length === 0 ? ['rules: []'] : ['rules:', ...entries]), ''].join('\n');
}

/** Everything some reader ends a line at, and the other control characters. */
const CONTROLS = /\s*[\u0000-\u001f\u007f-\u009f\u2028\u2029]+\s*/g;
const oneLine = (value: string): string => value.replace(CONTROLS, ' ').trim();

/** Bare when YAML reads the bare text back as this very string, else quoted; JSON's escapes are YAML's. */
function yamlValue(value: string): string {
  const line = oneLine(value);
  return line === '' || readsAs(line) ? line : JSON.stringify(line);
}

function readsAs(line: string): boolean {
  try {
    const doc = parseDocument(`k: ${line}`, { logLevel: 'silent' });
    return doc.errors.length === 0 && doc.warnings.length === 0 && JSON.stringify(doc.toJS()) === JSON.stringify({ k: line });
  } catch {
    return false;
  }
}
