import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isRefused, memberOf, namedComponents, ownerOf, parseChange, sentenceOf, type PlannedChange } from '../../../shared/architecture-change';
import { compareBuilt, NOT_COMPARED, type BuiltChange } from '../../../shared/architecture-change/built';
import { changeFactsOf, ReadingFailed, type CodeFactsProgram, type ComparedTrees, type ReadingGap, type TreeFacts, type TreeListing } from '../../code-facts/src';
import type { CheckCall } from './arguments';
import { rulesOf } from './base-rules';
import { CheckStopped } from './check-stopped';
import { Repository, type Span } from './repository';
import { besideProduct } from './unread-files';

/** The pages lie where `parts-of-code.yaml` does. */
const PAGES = 'docs/architecture';
const isPage = (file: string): boolean => /\.(md|blocks|picture\.json)$/.test(file);

export interface CheckAnswer extends BuiltChange {
  /** The commit the change was measured from. */
  readonly base: string;
  readonly head: string;
  /** What the confirmed change says of itself; null = there is none. */
  readonly planned: 'fits' | 'changes' | null;
  /** Code that changed, that nobody read and that is no part of the product. */
  readonly beside: readonly string[];
  readonly notes: readonly string[];
  /** The line of the head commit a name stands in; null = not known. */
  readonly lineOf: (item: { readonly name: string; readonly place: string }) => number | null;
}

const WHY: Readonly<Record<ReadingGap, string>> = {
  'no-typescript-code': 'There is no TypeScript and no JavaScript.',
  'parts-file': 'The file that names the parts cannot be read.',
  'too-large': 'The code is too large to be read.',
  'too-long': 'Reading the code took too long.',
  git: 'Git did not give the code. A clone that leaves files out has to fetch them first.',
  failed: 'The reader of code failed.',
  stopped: 'The check was stopped.',
  'damaged-facts': 'What was read of the code is damaged.',
};

/** One tree with its facts, and the file they lie in. */
interface ReadTree {
  readonly listing: TreeListing;
  readonly file: string;
  readonly facts: TreeFacts;
}

/** Compares a branch with its base: reads both from git, weighs what differs and holds it against the confirmed change. */
export class ArchitectureCheck {
  constructor(
    private readonly program: Pick<CodeFactsProgram, 'listingOf' | 'read' | 'compare'>,
    private readonly signal: AbortSignal,
  ) {}

  async run({ repo, base, head, plan, rules }: CheckCall): Promise<CheckAnswer> {
    const confirmed = plan === null ? null : await confirmedIn(plan);
    const planned = confirmed?.change ?? null;
    const repository = await Repository.open(repo);
    const span = await repository.span(base, head);
    const followed = await rulesOf(repository, span, rules);
    const pages = await pagesIn(repository, span);
    const { compared: all, before, after } = await this.compared(repository.folder, span);
    const { compared, beside } = besideProduct(all, after.facts);
    const weighed = { ...compared, change: { ...compared.change, levelsFile: followed.changed } };
    const built = compareBuilt(planned, weighed, changeFactsOf(after.facts, [...after.listing.unread, ...beside]), {
      base: changeFactsOf(before.facts, before.listing.unread),
      rules: followed.rules,
      named: namedComponents(pages),
      planText: confirmed?.text ?? '',
    });
    return {
      ...built,
      verdict: built.verdict === 'agrees' && followed.unread.length > 0 ? 'not_proven' : built.verdict,
      unread: [...built.unread, ...followed.unread],
      base: span.fork,
      head: span.head,
      planned: planned?.verdict ?? null,
      beside,
      notes: [
        ...(pages.length === 0 ? [`There are no architecture pages in ${PAGES}, so no single class counts as a component.`] : []),
        ...compared.change.unread.known.map(({ file, name }) => `${file} still imports what nobody read: ${name}. What changed behind it was not seen.`),
        ...followed.notes,
        ...notCompared(planned),
      ],
      lineOf: ({ name, place }) => lineIn(after.facts, name, place),
    };
  }

  /** Both trees are read one after the other: each can take more than a gigabyte. */
  private async compared(repo: string, { fork, head }: Span): Promise<{ readonly compared: ComparedTrees; readonly before: ReadTree; readonly after: ReadTree }> {
    const folder = await mkdtemp(path.join(tmpdir(), 'architecture-check-'));
    try {
      const [old, now] = [await this.program.listingOf(repo, fork), await this.program.listingOf(repo, head)];
      if (!old.hasCode && !now.hasCode) {
        throw new ReadingFailed('no-typescript-code', '');
      }
      const before = await this.read(repo, old, path.join(folder, 'before.json'));
      const after = await this.read(repo, now, path.join(folder, 'after.json'));
      const compared = await this.program.compare(repo, { commit: fork, file: before.file }, { commit: head, file: after.file }, this.start());
      return { compared, before, after };
    } catch (error) {
      throw error instanceof ReadingFailed ? new CheckStopped('not_proven', `${WHY[error.gap]}${error.detail === '' ? '' : ` (${error.detail})`}`) : error;
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async read(repo: string, listing: TreeListing, file: string): Promise<ReadTree> {
    await this.program.read(repo, listing, file, this.start());
    return { listing, file, facts: JSON.parse(await readFile(file, 'utf8')) as TreeFacts };
  }

  private readonly start = (): { readonly signal: AbortSignal; readonly onSpawn: () => void } => ({ signal: this.signal, onSpawn: () => undefined });
}

/** The pages before the change and after it, and those of the base today: a branch can be older than what they name. */
async function pagesIn(repository: Repository, { fork, target, head }: Span): Promise<readonly { readonly path: string; readonly text: string }[]> {
  const pages: { readonly path: string; readonly text: string }[] = [];
  for (const commit of new Set([fork, target, head])) {
    pages.push(...[...(await repository.texts(commit, PAGES, isPage))].map(([file, text]) => ({ path: file, text })));
  }
  return pages;
}

/** What the owner confirmed and no comparison answers. */
const notCompared = (planned: PlannedChange | null): readonly string[] => (planned?.verdict === 'changes' ? [`Not compared, so for a review to read: ${NOT_COMPARED.join(' ')}`] : []);

/** A text that is no confirmed change speaks of nothing, and nobody would see why everything is refused. */
async function confirmedIn(file: string): Promise<{ readonly text: string; readonly change: PlannedChange }> {
  const text = await readFile(file, 'utf8').catch(() => {
    throw new CheckStopped('could_not_run', `The confirmed change ${file} cannot be read.`);
  });
  const planned = parseChange(text);
  if (isRefused(planned.findings)) {
    const reasons = planned.findings.filter(({ weight }) => weight === 'refused').map((finding) => `line ${finding.line}: ${sentenceOf(finding)}`);
    throw new CheckStopped('could_not_run', `The confirmed change ${file} does not keep the form. ${reasons.join(' ')}`);
  }
  return { text, change: planned };
}

function lineIn({ places }: TreeFacts, name: string, file: string): number | null {
  const key = `${file}::${ownerOf(name)}`;
  const place = Object.hasOwn(places, key) ? places[key] : undefined;
  const member = memberOf(name);
  return (member !== null && place?.members !== undefined && Object.hasOwn(place.members, member) ? place.members[member]?.line : undefined) ?? place?.line ?? null;
}
