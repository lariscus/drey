/**
 * What the card of a planned architecture change says, and in which order. The rules:
 * - what nobody looked up is said to be not checked, never shown as right;
 * - a finding stands at the line of the plan it is about, and without such a line on top;
 * - a part without entries is left out, except where its absence would say something that nobody knows.
 */
import {
  changesOn,
  isRefused,
  movedIn,
  sentenceOf,
  type ChangedPage,
  type Checked,
  type CheckedChange,
  type Finding,
  type FindingWeight,
  type PageStep,
  type PlannedDecision,
  type PlannedItem,
} from '../architecture-change';
import type { ChangeReportView } from './change-report-view';

export interface ReportFinding {
  readonly weight: FindingWeight;
  readonly text: string;
}

/** A sentence of the card itself. */
export type ReportNote = 'nothing' | 'nobody' | 'no_decisions' | 'not_checked' | 'affected_intro' | 'users_unknown' | 'left_out';

export type ReportSays =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'note'; readonly note: ReportNote; readonly names: readonly string[] }
  | { readonly kind: 'component'; readonly name: string; readonly folder: string; readonly decides: string; readonly doesNotDecide: string }
  | { readonly kind: 'edge'; readonly from: string; readonly to: string; readonly member: string }
  | { readonly kind: 'item'; readonly name: string; readonly file: string; readonly text: string; readonly movesTo: string | null }
  | { readonly kind: 'affected'; readonly names: readonly string[]; readonly file: string; readonly uses: string }
  | { readonly kind: 'decision'; readonly id: string; readonly stance: PlannedDecision['stance']; readonly text: string }
  | { readonly kind: 'names'; readonly names: readonly string[] };

export interface ReportEntry {
  readonly says: ReportSays;
  readonly findings: readonly ReportFinding[];
  /** The rest was looked up, this was not. */
  readonly isUnchecked: boolean;
}

export type ReportPartId = 'why' | 'new' | 'changed' | 'gone' | 'affected' | 'decisions' | 'not_affected';

export interface ReportPart {
  readonly id: ReportPartId;
  /** Who says it: the plan, or whoever looked it up; `nobody` when it was not looked up. */
  readonly by: 'plan' | 'check' | 'nobody';
  readonly entries: readonly ReportEntry[];
}

export interface ReportPage {
  readonly path: string;
  readonly title: string;
  readonly fate: 'changed' | 'new' | 'gone';
  /** Null when its texts could not be compared; the findings say why. */
  readonly page: ChangedPage | null;
  /** How many places change. */
  readonly places: number;
  readonly findings: readonly ReportFinding[];
}

/** The one line that says how the check went; `partly`: nothing contradicts, but not everything was looked up. */
export interface ReportState {
  readonly kind: 'refused' | 'contradicts' | 'not_found' | 'unread' | 'partly' | 'agrees';
  readonly n: number;
}

export interface ChangeReport {
  readonly title: string;
  /** The plan needs nothing new, and nothing in it or in the check says otherwise; then `why` and `findings` are all there is to say. */
  readonly fits: boolean;
  readonly why: string;
  readonly state: ReportState;
  /** Why the code was not read; null when it was. */
  readonly unread: string | null;
  /** The findings that belong to no entry and no page. */
  readonly findings: readonly ReportFinding[];
  readonly parts: readonly ReportPart[];
  readonly pages: readonly ReportPage[];
}

export function changeReportOf({ change: checked, notAffected }: ChangeReportView): ChangeReport {
  const { change } = checked;
  const byPlace = new Findings(checked);
  const fits = fitsAsItSays(checked);
  // Only what is drawn may take a finding.
  const parts = fits ? [] : partsOf(checked, byPlace, notAffected);
  const pages = fits ? [] : pagesOf(checked, byPlace);
  return {
    title: change.title,
    fits,
    why: change.why,
    state: stateOf(checked),
    unread: checked.codeUnread,
    parts: parts.filter(({ entries }) => entries.length > 0),
    pages,
    // Only what parts and pages have left.
    findings: byPlace.rest(),
  };
}

/** The verdict is only a word of the plan: a decision that changes, or a finding with weight, says something else. */
const fitsAsItSays = ({ change, findings, decisions }: CheckedChange): boolean =>
  change.verdict === 'fits' && findings.every(({ weight }) => weight === 'noted') && decisions.every(({ stance }) => stance === 'fits');

const shown = (finding: Finding): ReportFinding => ({ weight: finding.weight, text: sentenceOf(finding) });

/** Hands out each finding once, to the line it is about. */
class Findings {
  private readonly open: Set<Finding>;

  constructor({ findings }: CheckedChange) {
    this.open = new Set(findings);
  }

  at(isAt: (finding: Finding) => boolean): readonly ReportFinding[] {
    const taken = [...this.open].filter(isAt);
    taken.forEach((finding) => this.open.delete(finding));
    return taken.map(shown);
  }

  /** The heavy ones first. */
  rest(): readonly ReportFinding[] {
    const order: readonly FindingWeight[] = ['refused', 'contradicts', 'not_found', 'noted'];
    return [...this.open].map(shown).sort((a, b) => order.indexOf(a.weight) - order.indexOf(b.weight));
  }
}

function stateOf(checked: CheckedChange): ReportState {
  const count = (weight: FindingWeight): number => checked.findings.filter((one) => one.weight === weight).length;
  const worst = (['refused', 'contradicts'] as const).find((weight) => count(weight) > 0);
  if (worst !== undefined) {
    return { kind: worst, n: count(worst) };
  }
  if (checked.codeUnread !== null) {
    return { kind: 'unread', n: 0 };
  }
  const notFound = count('not_found');
  return notFound > 0 ? { kind: 'not_found', n: notFound } : { kind: isAllChecked(checked) ? 'agrees' : 'partly', n: 0 };
}

function isAllChecked({ newComponents, newMembers, edges, changed, gone, decisions, leftOut, usersUnknown, pagesNotCompared }: CheckedChange): boolean {
  const lines = [...newComponents, ...newMembers, ...edges, ...changed, ...gone, ...decisions.filter(({ stance }) => stance !== 'new')];
  return leftOut.length + usersUnknown.length + pagesNotCompared.length === 0 && lines.every(({ standing }) => standing !== 'unchecked');
}

const entry = (says: ReportSays): ReportEntry => ({ says, findings: [], isUnchecked: false });
const note = (name: ReportNote, names: readonly string[] = []): ReportEntry => entry({ kind: 'note', note: name, names });

function partsOf(checked: CheckedChange, findings: Findings, notAffected: readonly string[] | undefined): readonly ReportPart[] {
  const { change, codeUnread } = checked;
  const moved = movedIn(change);
  // Of a text that could not be read in full nobody can say what it leaves out.
  const none = (name: ReportNote): readonly ReportEntry[] => (isRefused(change.findings) ? [] : [note(name)]);
  const line = <T extends Checked<{ readonly line: number }>>(one: T, says: ReportSays): ReportEntry => {
    const own = findings.at((finding) => finding.line === one.line);
    return { says, findings: own, isUnchecked: codeUnread === null && one.standing === 'unchecked' && own.length === 0 };
  };
  const item = (one: Checked<PlannedItem>): ReportEntry => line(one, { kind: 'item', name: one.target, file: one.file, text: one.text, movesTo: null });
  const plan = (id: ReportPartId, entries: readonly ReportEntry[], empty: readonly ReportEntry[] = []): ReportPart => ({ id, by: 'plan', entries: entries.length > 0 ? entries : empty });
  const gone = checked.gone.map((one) => {
    const to = moved.has(one.target) ? change.newComponents.find(({ name }) => name === one.target) : undefined;
    return line(one, { kind: 'item', name: one.target, file: one.file, text: one.text, movesTo: to?.folder ?? null });
  });
  return [
    plan('why', change.why === '' ? [] : [entry({ kind: 'text', text: change.why })]),
    plan('new', [
      ...checked.newComponents.map((one) => line(one, { kind: 'component', name: one.name, folder: one.folder, decides: one.decides, doesNotDecide: one.doesNotDecide })),
      ...checked.newMembers.map(item),
      ...checked.edges.map((one) => line(one, { kind: 'edge', from: one.from, to: one.to, member: one.member })),
    ]),
    plan('changed', checked.changed.map(item)),
    plan('gone', gone, none('nothing')),
    affectedOf(checked),
    plan('decisions', checked.decisions.map((one) => line({ ...one, standing: one.stance === 'new' ? 'agrees' : one.standing }, { kind: 'decision', id: one.id, stance: one.stance, text: one.text })), none('no_decisions')),
    { id: 'not_affected', by: notAffected === undefined ? 'nobody' : 'check', entries: notAffected === undefined ? [note('not_checked')] : notAffected.length === 0 ? [] : [entry({ kind: 'names', names: notAffected })] },
  ];
}

/** Who uses what changes. "Nobody" is said only when that was looked up for all of it. */
function affectedOf({ change, affected, codeUnread, usersUnknown, leftOut }: CheckedChange): ReportPart {
  if (codeUnread !== null || isRefused(change.findings)) {
    return { id: 'affected', by: 'nobody', entries: [note('not_checked')] };
  }
  const gaps = [...(usersUnknown.length > 0 ? [note('users_unknown', usersUnknown)] : []), ...(leftOut.length > 0 ? [note('left_out', leftOut)] : [])];
  const found = affected.map(({ names, file, uses }) => entry({ kind: 'affected', names, file, uses }));
  const entries = found.length > 0 ? [note('affected_intro'), ...found, ...gaps] : gaps.length > 0 ? gaps : [note('nobody')];
  return { id: 'affected', by: found.length === 0 && gaps.length > 0 ? 'nobody' : 'check', entries };
}

function pagesOf({ change, pages, pagesNotCompared }: CheckedChange, findings: Findings): readonly ReportPage[] {
  const paths = [...new Set([...change.pages.map(({ page }) => page), ...pages.map(({ path }) => path), ...pagesNotCompared])];
  const stepAt = (line: number): PageStep | undefined => [...change.pages].reverse().find((step) => step.line <= line);
  return paths.map((path) => {
    const steps = change.pages.filter((step) => step.page === path);
    const page = pages.find((one) => one.path === path) ?? null;
    return {
      path,
      title: page?.title ?? path,
      fate: steps.some(({ place }) => place === 'new_page') ? 'new' : steps.some(({ place }) => place === 'gone_page') ? 'gone' : 'changed',
      page,
      places: page === null ? 0 : changesOn(page).length,
      // The signs nobody sees are named with their own line inside the text; every other finding with the page line.
      findings: findings.at(({ kind, line }) => (kind === 'hidden_signs' ? stepAt(line)?.page === path : steps.some((step) => step.line === line))),
    };
  });
}

/** Whether the text of a finding stands out or only says something worth knowing. */
export const isLoud = ({ weight }: ReportFinding): boolean => weight !== 'noted';

/** What *Confirm* does with this report: nothing, when the text cannot be taken for what it says. */
export const confirmsHow = ({ state }: ChangeReport): 'confirm' | 'anyway' | 'never' => (state.kind === 'refused' ? 'never' : state.kind === 'contradicts' ? 'anyway' : 'confirm');
