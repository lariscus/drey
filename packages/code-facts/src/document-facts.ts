import type { DecisionFact, DocumentFacts, FormatFact, PackageFact } from './facts';
import { manifests } from './manifests';
import { CYCLES_FILE, isDecisionFile, isFixedRulesFile, isLintRuleFile, isSpecFile, PARTS_FILE } from './tree-files';

type Texts = ReadonlyMap<string, string>;
type Ids = ReadonlyMap<string, string>;

const KEY_LINE = /^[ \t]*(?:- )?([a-z][\w-]*):(?=\s|$)/gm;
const KEY_ROW = /^\|\s*`([\w.-]+)`/gm;
const PLACE = /`((?:[\w.<>*-]+\/)+[\w.<>*-]*|[\w<>*-]+\.(?:json|md|jsonl|ndjson|yaml|toml))`/g;
/** Paths that name source code, not a stored file. */
const SOURCE_PLACE = /\.(ts|mjs|css|html)$|^(src|electron|shared|packages|plugins|docs|libs|apps|e2e|scripts|specs|core|services|store|fleet|contracts|server)\//;

const all = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map((match) => match[1] ?? '');
const sorted = (names: readonly string[]): string[] => [...new Set(names)].sort();
const pick = (texts: Texts, wanted: (path: string) => boolean): [string, string][] => [...texts].filter(([path]) => wanted(path));

export function formatOf(text: string): FormatFact {
  return { keys: sorted([...all(text, KEY_LINE), ...all(text, KEY_ROW)]), places: sorted(all(text, PLACE).filter((place) => !SOURCE_PLACE.test(place))) };
}

/** The body of the first `## ` section whose heading matches, on one line; '' without one. */
function sectionOf(text: string, heading: RegExp): string {
  const sections = text.replaceAll('\r', '').split(/^(?=## )/m);
  return (sections.find((section) => heading.test(section.split('\n')[0] ?? '')) ?? '').replace(/\s+/g, ' ').trim();
}

export function decisionOf(text: string): DecisionFact {
  const status = /^(?:\| \*\*Status\*\* \| (.*?) \||[-*]?\s*(?:\*\*)?Status:?(?:\*\*)?:?\s*(.*))/m.exec(text);
  return { status: (status?.[1] ?? status?.[2] ?? '').trim().slice(0, 40), decision: sectionOf(text, /^## Decision( outcome)?\s*$/i) };
}

function countOf(json: string | undefined): number {
  try {
    const read: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(read) ? read.flat().length : 0;
  } catch {
    return 0;
  }
}

export function documentFacts(texts: Texts, ids: Ids): DocumentFacts {
  return {
    formats: Object.fromEntries(pick(texts, isSpecFile).map(([path, text]) => [path, formatOf(text)])),
    decisions: Object.fromEntries(pick(texts, isDecisionFile).map(([path, text]) => [path, decisionOf(text)])),
    ruleFiles: Object.fromEntries(pick(texts, isLintRuleFile).map(([path]) => [path, ids.get(path) ?? ''])),
    invariants: pick(texts, isFixedRulesFile).map(([, text]) => sectionOf(text, /invariant/i)).join('\n').trim(),
    cycles: countOf(texts.get(CYCLES_FILE)),
    parts: texts.get(PARTS_FILE) ?? null,
  };
}

/** The packages the tree's manifests name; what is needed at run time in one place counts so. */
export function packageFacts(texts: Texts): Record<string, PackageFact> {
  const found = new Map<string, PackageFact>();
  for (const kind of ['devDependencies', 'optionalDependencies', 'dependencies']) {
    for (const [path, manifest] of manifests(texts)) {
      for (const [name, version] of Object.entries(manifest[kind] ?? {})) {
        found.set(name, { version: String(version), dev: kind === 'devDependencies', in: path });
      }
    }
  }
  return Object.fromEntries(found);
}
