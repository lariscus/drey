// i18n: catalog
/** The rows of the change report: one for each part, in a fixed order, short enough to be read in a minute. */
import type { ReportEntry, ReportNote, ReportPart, ReportPartId, ReportSays } from '../../../shared/cards/change-report-model';
import type { MessageKey } from '../../../shared/i18n';
import { button, el, findingsList, sentence, sign, words, type ChangeReportDeps, type Child } from './change-report-dom';

export interface RowsDeps extends ChangeReportDeps {
  /** Goes to the place on a page that speaks of the first of these names; null when no page does. */
  readonly goTo: (names: readonly string[]) => (() => void) | null;
}

const PARTS = {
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

export function drawParts(deps: RowsDeps, parts: readonly ReportPart[]): HTMLElement {
  // Two columns where there is room: what the plan does, and what it meets.
  const isSecond = ({ id }: ReportPart): boolean => id === 'affected' || id === 'decisions' || id === 'not_affected';
  const column = (own: readonly ReportPart[]): readonly HTMLElement[] => (own.length === 0 ? [] : [el('dl', 'cr-column', ...own.map((part) => drawPart(deps, part)))]);
  return el('div', 'cr-rows', ...column(parts.filter((part) => !isSecond(part))), ...column(parts.filter(isSecond)));
}

function drawPart(deps: RowsDeps, { id, by, entries }: ReportPart): HTMLElement {
  const { t, icon } = deps;
  const rows = entries.map((one) => drawEntry(deps, one));
  const body = id === 'affected' ? folded(deps, rows) : rows;
  const row = el('div', 'cr-row', el('dt', '', t(PARTS[id]), sign(icon(BY[by].icon, 16), 'cr-by', t(BY[by].key))), el('dd', '', ...body));
  row.dataset['part'] = id;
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

function drawEntry(deps: RowsDeps, { says, findings, isUnchecked }: ReportEntry): HTMLElement {
  const open = isUnchecked ? [' ', el('span', 'cr-open', deps.t('cards.change.not_checked'))] : [];
  return el('div', 'cr-entry', el('div', '', ...drawSays(deps, says), ...open), ...findingsList(deps, findings));
}

function drawSays(deps: RowsDeps, says: ReportSays): readonly Child[] {
  const { t } = deps;
  switch (says.kind) {
    case 'text':
      return [words(says.text)];
    case 'note':
      return [el('span', 'cr-quiet', t(NOTES[says.note], { names: words(says.names.join(', ')) }))];
    case 'component':
      return drawComponent(deps, says);
    case 'edge':
      return [name(deps, says.from, []), ' → ', name(deps, says.to, [says.member]), ...(says.member === '' ? [] : [' ', el('code', '', words(`${says.member}()`))])];
    case 'item':
      return drawItem(deps, says);
    case 'affected':
      return drawAffected(deps, says);
    case 'decision':
      return [...(says.id === '' ? [] : [el('strong', '', words(says.id)), ' ']), el('span', 'cr-stance', t(STANCES[says.stance])), says.text === '' ? '' : `: ${words(says.text)}`];
    case 'names':
      return [t('cards.change.names', { n: says.names.length, names: words(says.names.join(', ')) })];
  }
}

function drawComponent(deps: RowsDeps, { name: own, folder, decides, doesNotDecide }: Extract<ReportSays, { kind: 'component' }>): readonly Child[] {
  const { t } = deps;
  const node = name(deps, own, []);
  return [
    ...(decides === '' ? [node] : sentence(t, 'cards.change.decides', { name: node, what: words(decides) })),
    ...(doesNotDecide === '' ? [] : [' ', ...sentence(t, 'cards.change.not_decides', { what: words(doesNotDecide) })]),
    ' ',
    el('span', 'cr-place', words(folder)),
  ];
}

function drawItem(deps: RowsDeps, { name: own, file, text, movesTo }: Extract<ReportSays, { kind: 'item' }>): readonly Child[] {
  const [owner = own, member] = own.split('.');
  return [
    name(deps, own, member === undefined ? [owner] : [member, owner]),
    ...(file === '' ? [] : [' ', el('span', 'cr-place', words(file))]),
    text === '' ? '' : `: ${words(text)}`,
    ...(movesTo === null ? [] : [' ', el('span', 'cr-quiet', deps.t('cards.change.moves', { folder: words(movesTo) }))]),
  ];
}

function drawAffected({ t }: RowsDeps, { names, file, uses }: Extract<ReportSays, { kind: 'affected' }>): readonly Child[] {
  const who = el('strong', '', words(names.length === 0 ? file : names.join(', ')));
  return [...sentence(t, 'cards.change.uses', { name: who, what: words(uses) }), ...(names.length === 0 ? [] : [' ', el('span', 'cr-place', words(file))])];
}

/** A name of the code. Where a changed page speaks of it, it leads there. */
function name({ t, goTo }: RowsDeps, own: string, others: readonly string[]): HTMLElement {
  const go = goTo([own, ...others].filter((one) => one !== ''));
  if (go === null) {
    return el('strong', '', words(own));
  }
  const node = button('cr-name', go, words(own));
  node.title = t('cards.change.go', { name: words(own) });
  return node;
}
