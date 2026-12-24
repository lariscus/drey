import type { TreeFacts } from './facts';
import { PartMap } from './part-map';

/** A part of the folder rule with more files than this is proposed in pieces. */
const LARGE_PART = 250;
/** A folder with fewer files stays with its part. */
const OWN_PART = 25;

const HEAD = [
  '# The parts of this code, for the check of an order\'s architecture. Proposed from the folders; correct the names.',
  '# A folder inside another one wins. What is not named here is a part by its folder.',
];

/** The folders of a large part that carry enough files to be parts of their own, two levels deep at most. */
function piecesOf(part: string, files: readonly string[]): string[] {
  const root = files.every((file) => file.startsWith(`${part}/src/`)) ? `${part}/src` : part;
  const counts = new Map<string, number>();
  for (const file of files) {
    const below = file.slice(root.length + 1).split('/').slice(0, -1);
    [1, 2].filter((depth) => below.length >= depth).forEach((depth) => {
      const folder = `${root}/${below.slice(0, depth).join('/')}`;
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    });
  }
  return [...counts].filter(([, count]) => count >= OWN_PART).map(([folder]) => folder).sort();
}

export function proposeParts(facts: TreeFacts): string {
  const rule = new PartMap(null);
  const files = Object.keys(facts.files);
  const byPart = new Map<string, string[]>();
  files.forEach((file) => byPart.set(rule.part(file), [...(byPart.get(rule.part(file)) ?? []), file]));
  const lines = [...byPart].sort(([a], [b]) => a.localeCompare(b)).flatMap(([part, own]) => {
    const pieces = own.length > LARGE_PART ? piecesOf(part, own) : [];
    return [part, ...pieces].map((folder) => `  ${folder.replace(/^(packages|plugins|libs|apps)\//, '').replace('/src/', '/')}: ${folder}`);
  });
  const guards = files.filter((file) => rule.isGuard(file)).sort();
  const formats = Object.keys(facts.documents.formats).filter((file) => rule.isFormat(file)).sort();
  const list = (key: string, values: readonly string[]): string[] => (values.length === 0 ? [] : [`${key}:`, ...values.map((value) => `  - ${value}`)]);
  return [...HEAD, 'parts:', ...lines, ...list('guards', guards), ...list('formats', formats), ''].join('\n');
}
