// i18n: catalog
/** The rows of the change report: one for each part, in a fixed order, short enough to be read in a minute. */
import { ownerOf } from '../../../shared/architecture-change';
import type { ChangeReportCallbacks } from '../../../shared/cards';
import type { ReportEntry, ReportNote, ReportPart, ReportPartId, ReportSays } from '../../../shared/cards/change-report-model';
import type { MessageKey } from '../../../shared/i18n';
import { partKey, putButton } from './change-report-comments';
import { button, el, findingsList, sentence, sign, words, type ChangeReportDeps, type Child } from './change-report-dom';

export interface RowsDeps extends ChangeReportDeps {
  /** Goes to the place on a page that speaks of the first of these names; null when no page does. */
  readonly goTo: (names: readonly string[]) => (() => void) | null;
  /** The report stands above picture and pages: files are named in tooltips. Null: it stands on its own. */
  readonly beside: Pick<ChangeReportCallbacks, 'onOpenFile' | 'onShowFunction'> | null;
}

export const PARTS = {
  why: 'cards.change.part.why',
  new: 'cards.change.part.new',
  changed: 'cards.change.part.changed',
  gone: 'cards.change.part.gone',
  affected: 'cards.change.part.affected',
  decisions: 'cards.change.part.decisions',
  not_affected: 'cards.change.part.not_affected',
} as const satisfies Record<ReportPartId, MessageKey>;

const NOTES = {
  nothing: 'cards.change.note.nothing',
  nobody: 'cards.change.note.nobody',
  no_decisions: 'cards.change.note.no_decisions',
  not_checked: 'cards.change.not_checked',
  affected_intro: 'cards.change.note.affected_intro',
  users_unknown: 'cards.change.note.users_unknown',
  left_out: 'cards.change.note.left_out',
  other_users: 'cards.change.note.other_users',
  unsure: 'cards.change.note.unsure',
} as const satisfies Record<ReportNote, MessageKey>;

const STANCES = {
  fits: 'cards.change.decision.fits',
  replaced: 'cards.change.decision.replaced',
  new: 'cards.change.decision.new',
} as const;

const BY = {
  plan: { icon: 'pencil', key: 'cards.change.by.plan' },
  check: { icon: 'check', key: 'cards.change.by.check' },
  nobody: { icon: 'help-circle', key: 'cards.change.by.nobody' },
} as const satisfies Record<ReportPart['by'], { icon: string; key: MessageKey }>;

/** So many affected files or names stand there at once; the rest opens below them. */
const SHOWN = 8;
/** So many calls that could not be placed are named; the tooltip has all. */
const SHOWN_PLACES = 3;

export function drawParts(deps: RowsDeps, parts: readonly ReportPart[]): HTMLElement {
  // Two columns where there is room: what the plan does, and what it meets.
  const isSecond = ({ id }: ReportPart): boolean => id === 'affected' || id === 'decisions' || id === 'not_affected';
  const column = (own: readonly ReportPart[]): readonly HTMLElement[] => (own.length === 0 ? [] : [el('dl', 'cr-column', ...own.map((part) => drawPart(deps, part)))]);
  return el('div', 'cr-rows', ...column(parts.filter((part) => !isSecond(part))), ...column(parts.filter(isSecond)));
}

function drawPart(deps: RowsDeps, { id, by, entries }: ReportPart): HTMLElement {
  const { t, icon } = deps;
  const rows = entries.map((one) => drawEntry(deps, one));
  // Only the long part folds: what is said after it stays in sight.
  const last = entries.map(({ says }) => says.kind).lastIndexOf('affected') + 1;
  const body = id === 'affected' ? [...folded(deps, rows.slice(0, last)), ...rows.slice(last)] : rows;
  const words = el('dd', '', ...body);
  const row = el('div', 'cr-row', el('dt', '', t(PARTS[id]), sign(icon(BY[by].icon, 16), 'cr-by', t(BY[by].key))), words);
  row.dataset['part'] = id;
  putButton(deps, row, { part: partKey(deps.comments, id), heading: t(PARTS[id]), passage: words });
  return row;
}

/** The first of a long list, and a button that opens the rest below them. */
function folded({ t }: RowsDeps, rows: readonly HTMLElement[]): readonly HTMLElement[] {
  if (rows.length <= SHOWN + 2) {
    return rows;
  }
  const rest = el('div', '', ...rows.slice(SHOWN));
  rest.hidden = true;
  const more = button('cr-link', () => {
    rest.hidden = !rest.hidden;
    more.textContent = rest.hidden ? t('cards.change.more', { n: rows.length - SHOWN }) : t('cards.change.less');
    more.setAttribute('aria-expanded', String(!rest.hidden));
  });
  more.textContent = t('cards.change.more', { n: rows.length - SHOWN });
  more.dataset['control'] = 'more';
  more.setAttribute('aria-expanded', 'false');
  return [...rows.slice(0, SHOWN), more, rest];
}

function drawEntry(deps: RowsDeps, { says, findings, wrong, isUnchecked }: ReportEntry): HTMLElement {
  const open = isUnchecked ? [' ', el('span', 'cr-open', deps.t('cards.change.not_checked'))] : [];
  return el('div', 'cr-entry', el('div', '', ...drawSays(deps, says, deps.beside === null ? [] : wrong), ...open), ...findingsList(deps, findings));
}

/** `wrong`: the names that do not fit; none where the findings stand below the entry. */
function drawSays(deps: RowsDeps, says: ReportSays, wrong: readonly string[]): readonly Child[] {
  const { t } = deps;
  switch (says.kind) {
    case 'text':
      return [words(says.text)];
    case 'ask':
      return [drawAsk(deps, says)];
    case 'note':
      return [drawNote(deps, says)];
    case 'component':
      return drawComponent(deps, says, wrong.length > 0);
    case 'edge':
      return drawEdge(deps, says, wrong);
    case 'item':
      return drawItem(deps, says, wrong.length > 0);
    case 'affected':
      return drawAffected(deps, says);
    case 'decision':
      return [...(says.id === '' ? [] : [drawDecision(deps, says, wrong.length > 0), ' ']), el('span', 'cr-stance', t(STANCES[says.stance])), says.text === '' ? '' : `: ${words(says.text)}`];
    case 'names':
      return [says.of === null ? t('cards.change.names', { n: says.names.length, names: words(says.names.join(', ')) }) : t(says.names.length === 0 ? 'cards.change.names_none' : 'cards.change.names_of', { n: says.names.length, all: says.of, names: words(says.names.join(', ')) })];
    case 'functions':
      return sentence(t, 'cards.change.serves', { names: el('span', '', ...says.functions.flatMap(({ id, name: own }, at) => [at === 0 ? '' : ', ', drawFunction(deps, id, own)])) });
  }
}

function drawEdge(deps: RowsDeps, { from, fromFile, to, toFile, member }: Extract<ReportSays, { kind: 'edge' }>, wrong: readonly string[]): readonly Child[] {
  const place = (file: string): readonly Child[] => (file === '' || deps.beside !== null ? [] : [' ', el('span', 'cr-place', words(file))]);
  const isFromWrong = isAt(from, wrong);
  return [
    name(deps, from, [], { isWrong: isFromWrong, file: fromFile }),
    ...place(fromFile),
    ' → ',
    name(deps, to, [member], { isWrong: isAt(to, wrong) || (wrong.length > 0 && !isFromWrong), file: toFile }),
    ...place(toFile),
    ...(member === '' ? [] : [' ', el('code', '', words(`${member}()`))]),
  ];
}

function drawAsk({ t }: RowsDeps, { sentence: said, page }: Extract<ReportSays, { kind: 'ask' }>): HTMLElement {
  const node = el('span', '', t(page === '' ? 'cards.change.ask.missing' : 'cards.change.ask.false', { sentence: words(said) }));
  node.title = words(page);
  return node;
}

/** Whether one of the names that do not fit is this component or a member of it. */
const isAt = (own: string, wrong: readonly string[]): boolean => wrong.some((one) => one === own || ownerOf(one) === own);

/** Above a picture the files nobody read are counted: the picture has their list. */
function drawNote({ t, beside }: RowsDeps, { note, names, n }: Extract<ReportSays, { kind: 'note' }>): HTMLElement {
  const all = words(names.join(', '));
  const some = note === 'unsure' && names.length > SHOWN_PLACES ? `${words(names.slice(0, SHOWN_PLACES).join(', '))}, …` : all;
  const node = el('span', 'cr-quiet', beside !== null && note === 'left_out' ? t('cards.change.note.left_out_count', { n }) : t(NOTES[note], { names: some, n }));
  node.title = all;
  return node;
}

function drawDecision({ beside }: RowsDeps, { id, path }: Extract<ReportSays, { kind: 'decision' }>, isWrong: boolean): HTMLElement {
  const open = beside?.onOpenFile;
  if (open === undefined || path === null) {
    return el('strong', isWrong ? 'cr-wrong' : '', words(id));
  }
  const node = button(isWrong ? 'cr-name cr-wrong' : 'cr-name', () => open(path, id), words(id));
  node.title = words(path);
  return node;
}

function drawFunction({ beside }: RowsDeps, id: string, own: string): HTMLElement {
  const show = beside?.onShowFunction;
  return show === undefined ? el('span', '', words(own)) : button('cr-link', () => show(id), words(own));
}

function drawComponent(deps: RowsDeps, { name: own, folder, decides, doesNotDecide }: Extract<ReportSays, { kind: 'component' }>, isWrong: boolean): readonly Child[] {
  const { t } = deps;
  const node = name(deps, own, [], { isWrong, file: folder });
  if (deps.beside !== null) {
    return decides === '' ? [node] : sentence(t, 'cards.change.decides', { name: node, what: words(decides) });
  }
  return [
    ...(decides === '' ? [node] : sentence(t, 'cards.change.decides', { name: node, what: words(decides) })),
    ...(doesNotDecide === '' ? [] : [' ', ...sentence(t, 'cards.change.not_decides', { what: words(doesNotDecide) })]),
    ' ',
    el('span', 'cr-place', words(folder)),
  ];
}

function drawItem(deps: RowsDeps, { name: own, file, text, movesTo }: Extract<ReportSays, { kind: 'item' }>, isWrong: boolean): readonly Child[] {
  const [owner = own, member] = own.split('.');
  return [
    name(deps, own, member === undefined ? [owner] : [member, owner], { isWrong, file }),
    ...(file === '' || deps.beside !== null ? [] : [' ', el('span', 'cr-place', words(file))]),
    text === '' ? '' : `: ${words(text)}`,
    ...(movesTo === null ? [] : [' ', el('span', 'cr-quiet', deps.t('cards.change.moves', { folder: words(movesTo) }))]),
  ];
}

function drawAffected(deps: RowsDeps, { names, file, uses, may }: Extract<ReportSays, { kind: 'affected' }>): readonly Child[] {
  const { t, beside } = deps;
  const how = may ? 'cards.change.may_use' : 'cards.change.uses';
  const open = beside?.onOpenFile;
  if (open !== undefined) {
    const nodes = (names.length === 0 ? [file.slice(file.lastIndexOf('/') + 1)] : names).flatMap((one, at) => {
      const node = button('cr-name', () => open(file, one), words(one));
      node.title = words(file);
      return [at === 0 ? '' : ', ', node];
    });
    return sentence(t, how, { name: el('span', '', ...nodes), what: words(uses) });
  }
  const who = names.length === 0 ? el('strong', '', words(file)) : el('span', '', ...names.flatMap((one, at) => [at === 0 ? '' : ', ', name(deps, one, [])]));
  return [...sentence(t, how, { name: who, what: words(uses) }), ...(names.length === 0 ? [] : [' ', el('span', 'cr-place', words(file))])];
}

/** A name of the code. Where a changed page speaks of it, it leads there. */
function name({ t, goTo, beside }: RowsDeps, own: string, others: readonly string[], { isWrong = false, file = '' }: { readonly isWrong?: boolean; readonly file?: string } = {}): HTMLElement {
  const go = goTo([own, ...others].filter((one) => one !== ''));
  if (go === null) {
    return el('strong', '', words(own));
  }
  const node = button(isWrong ? 'cr-name cr-wrong' : 'cr-name', go, words(own));
  node.title = beside === null ? t('cards.change.go', { name: words(own) }) : [t('cards.change.go_both', { name: words(own) }), words(file)].filter((one) => one !== '').join('\n');
  return node;
}
