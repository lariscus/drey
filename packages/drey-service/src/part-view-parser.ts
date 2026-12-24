import { COMPONENT_ACTIONS, type ComponentAction } from '../../../shared/plugin-api/service-part';
import type { ServiceBlock, ServiceBlockRow, ServiceMenuChoice, ServiceMenuEntry, ServiceNotice, ServicePartLook, ServicePartView, ServiceRowView, ServiceSettingsRow } from '../../../shared/plugin-api/service-view';
import { isOpenWord } from '../../../shared/service-open';
import { CheckedReader, given } from './checked-reader';

/** How much of a part's view is drawn; the rest is left out (`shared/plugin-api/service-view.ts` tells the parts). */
export const VIEW_LIMITS = { label: 200, text: 500, question: 2_000, id: 100, blocks: 20, blockRows: 100, menu: 20, choices: 50, places: 100, notices: 20 } as const;

const TONES: readonly unknown[] = ['good', 'warn', 'plain'];

export interface CheckedView {
  readonly view: ServicePartView;
  /** The places where something was left out or cut. */
  readonly problems: readonly string[];
}

/** What a part shows, taken value by value; rows only for the part's own components. Throws when it is no view at all. */
export function checkedView(raw: unknown, components: readonly string[]): CheckedView {
  const reader = new CheckedReader();
  const view = reader.record(raw, 'view');
  if (view === undefined) {
    throw new Error('what it shows is not an object');
  }
  const looks = new LookParser(reader, components);
  const gone = view['gone'] === undefined ? undefined : reader.record(view['gone'], 'gone');
  return {
    view: {
      ...looks.look(view),
      ...given('gone', gone && looks.look(gone)),
      ...given('sessions', view['sessions'] === undefined ? undefined : sessionWords(reader, view['sessions'])),
      ...given('waiting', view['waiting'] === undefined ? undefined : reader.whole(view['waiting'], 'waiting', 0, Number.MAX_SAFE_INTEGER)),
      ...given('notices', view['notices'] === undefined ? undefined : noticesOf(reader, view['notices'])),
    },
    problems: reader.problems,
  };
}

function sessionWords(reader: CheckedReader, raw: unknown): ServicePartView['sessions'] {
  const words = reader.record(raw, 'sessions');
  return (
    words && {
      ...given('counted', reader.optionalText(words['counted'], 'sessions.counted', VIEW_LIMITS.label)),
      ...given('note', reader.optionalText(words['note'], 'sessions.note', VIEW_LIMITS.text)),
    }
  );
}

function noticesOf(reader: CheckedReader, raw: unknown): readonly ServiceNotice[] {
  const ids = new Set<string>();
  return reader.list(raw, 'notices', VIEW_LIMITS.notices, (one) => {
    const notice = reader.record(one, 'notices[]');
    return notice && noticeOf(reader, notice, ids);
  });
}

/** A name that is too long is refused, not cut: cut, two would be one. */
const isName = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= VIEW_LIMITS.id;

function noticeOf(reader: CheckedReader, raw: Readonly<Record<string, unknown>>, ids: Set<string>): ServiceNotice | undefined {
  const { id, tag, open } = raw;
  const title = reader.text(raw['title'], 'notices[].title', VIEW_LIMITS.label);
  if (!isName(id) || ids.has(id) || !isName(tag) || title === undefined || title.trim() === '') {
    return reader.bad('notices[]');
  }
  ids.add(id);
  return {
    id,
    tag,
    title,
    ...given('body', reader.optionalText(raw['body'], 'notices[].body', VIEW_LIMITS.text)),
    ...given('open', open === undefined || isOpenWord(open) ? open : reader.bad('notices[].open')),
  };
}

/** The rows, blocks and menu of a view, or of what stands while the service is gone. */
class LookParser {
  constructor(
    private readonly reader: CheckedReader,
    private readonly components: readonly string[],
  ) {}

  look(raw: Readonly<Record<string, unknown>>): ServicePartLook {
    const { reader } = this;
    const ids = new Set<string>();
    return {
      rows: this.rows(raw['rows']),
      ...(raw['blocks'] === undefined ? {} : { blocks: reader.list(raw['blocks'], 'blocks', VIEW_LIMITS.blocks, (one) => this.block(one)) }),
      ...(raw['menu'] === undefined ? {} : { menu: reader.list(raw['menu'], 'menu', VIEW_LIMITS.menu, (one) => this.entry(one, ids)) }),
    };
  }

  private rows(raw: unknown): Readonly<Record<string, ServiceRowView>> {
    const rows = Object.entries(this.reader.record(raw, 'rows') ?? {});
    if (rows.some(([name]) => !this.components.includes(name))) {
      this.reader.bad('rows: a component that is not its own');
    }
    return Object.fromEntries(rows.flatMap(([name, value]) => {
      const row = this.components.includes(name) ? this.row(value) : undefined;
      return row === undefined ? [] : [[name, row] as const];
    }));
  }

  private row(raw: unknown): ServiceRowView | undefined {
    const row = this.reader.record(raw, 'rows[]');
    const label = row && this.reader.text(row['label'], 'rows[].label', VIEW_LIMITS.label);
    if (row === undefined || label === undefined) {
      return undefined;
    }
    return {
      label,
      detail: this.reader.text(row['detail'], 'rows[].detail', VIEW_LIMITS.text) ?? '',
      actions: this.actions(row['actions'], 'rows[].actions'),
      ...(row['log'] === true ? { log: true as const } : {}),
      settings: row['settings'] === null || row['settings'] === undefined ? null : this.settings(row['settings']),
    };
  }

  private settings(raw: unknown): ServiceSettingsRow | null {
    const row = this.reader.record(raw, 'rows[].settings');
    if (row === undefined) {
      return null;
    }
    return {
      ...given('about', this.reader.optionalText(row['about'], 'rows[].settings.about', VIEW_LIMITS.text)),
      ...given('state', this.reader.optionalText(row['state'], 'rows[].settings.state', VIEW_LIMITS.label)),
      actions: this.actions(row['actions'], 'rows[].settings.actions'),
    };
  }

  private actions(raw: unknown, place: string): readonly ComponentAction[] {
    const taken = new Set<ComponentAction>();
    return this.reader.list(raw, place, COMPONENT_ACTIONS.length, (one) => {
      const action = COMPONENT_ACTIONS.find((known) => known === one);
      if (action === undefined || taken.has(action)) {
        return this.reader.bad(place);
      }
      taken.add(action);
      return action;
    });
  }

  private block(raw: unknown): ServiceBlock | undefined {
    const block = this.reader.record(raw, 'blocks[]');
    const title = block && this.reader.text(block['title'], 'blocks[].title', VIEW_LIMITS.label);
    return block === undefined || title === undefined ? undefined : { title, rows: this.reader.list(block['rows'], 'blocks[].rows', VIEW_LIMITS.blockRows, (one) => this.blockRow(one)) };
  }

  private blockRow(raw: unknown): ServiceBlockRow | undefined {
    const place = 'blocks[].rows[]';
    const row = this.reader.record(raw, place);
    const label = row && this.reader.text(row['label'], `${place}.label`, VIEW_LIMITS.label);
    const text = row && this.reader.text(row['text'], `${place}.text`, VIEW_LIMITS.text);
    if (row === undefined || label === undefined || text === undefined) {
      return undefined;
    }
    return {
      label,
      text,
      ...given('places', row['places'] === undefined ? undefined : this.places(row['places'], `${place}.places`)),
      ...given('percent', row['percent'] === undefined ? undefined : this.percent(row['percent'], `${place}.percent`)),
      ...given('mark', row['mark'] === undefined ? undefined : this.mark(row['mark'], `${place}.mark`)),
    };
  }

  private places(raw: unknown, at: string): ServiceBlockRow['places'] {
    const places = this.reader.record(raw, at);
    const total = places && this.reader.whole(places['total'], at, 0, VIEW_LIMITS.places);
    const said = total === undefined ? undefined : this.reader.whole(places?.['busy'], at, 0, Number.MAX_SAFE_INTEGER);
    const busy = said === undefined || total === undefined ? undefined : Math.min(said, total);
    if (busy !== said) {
      this.reader.bad(at);
    }
    const words = places && this.reader.text(places['words'], at, VIEW_LIMITS.label);
    return total === undefined || busy === undefined || words === undefined ? undefined : { busy, total, words };
  }

  private percent(raw: unknown, at: string): number | null | undefined {
    if (raw === null) {
      return null;
    }
    if (typeof raw !== 'number' || Number.isNaN(raw)) {
      return this.reader.bad(at);
    }
    if (raw < 0 || raw > 100) {
      this.reader.bad(at);
    }
    return Math.min(100, Math.max(0, raw));
  }

  private mark(raw: unknown, at: string): ServiceBlockRow['mark'] {
    const mark = this.reader.record(raw, at);
    const text = mark && this.reader.text(mark['text'], at, VIEW_LIMITS.label);
    return text === undefined || !TONES.includes(mark?.['tone']) ? this.reader.bad(at) : { text, tone: mark?.['tone'] as NonNullable<ServiceBlockRow['mark']>['tone'] };
  }

  /** An entry whose question or submenu cannot be read is left out whole: it must not be done unasked. */
  private entry(raw: unknown, ids: Set<string>): ServiceMenuEntry | undefined {
    const entry = this.reader.record(raw, 'menu[]');
    const choice = entry && this.choice(entry, 'menu[]', ids);
    if (entry === undefined || choice === undefined) {
      return undefined;
    }
    const confirm = entry['confirm'] === undefined ? undefined : this.question(entry['confirm']);
    if ((entry['confirm'] !== undefined && confirm === undefined) || (entry['choices'] !== undefined && !Array.isArray(entry['choices']))) {
      return this.reader.bad('menu[]');
    }
    return {
      ...choice,
      enabled: typeof entry['enabled'] === 'boolean' ? entry['enabled'] : (this.reader.bad('menu[].enabled') ?? false),
      ...(entry['choices'] === undefined ? {} : { choices: this.reader.list(entry['choices'], 'menu[].choices', VIEW_LIMITS.choices, (one) => this.checkable(one, ids)) }),
      ...given('confirm', confirm),
    };
  }

  private checkable(raw: unknown, ids: Set<string>): (ServiceMenuChoice & { readonly checked: boolean }) | undefined {
    const one = this.reader.record(raw, 'menu[].choices[]');
    const choice = one && this.choice(one, 'menu[].choices[]', ids);
    return choice && { ...choice, checked: one?.['checked'] === true };
  }

  private choice(raw: Readonly<Record<string, unknown>>, at: string, ids: Set<string>): ServiceMenuChoice | undefined {
    const { id } = raw;
    if (typeof id !== 'string' || id === '' || id.length > VIEW_LIMITS.id || ids.has(id)) {
      return this.reader.bad(`${at}.id`);
    }
    const label = this.reader.text(raw['label'], `${at}.label`, VIEW_LIMITS.label);
    if (label === undefined) {
      return undefined;
    }
    ids.add(id);
    return { id, label };
  }

  private question(raw: unknown): ServiceMenuEntry['confirm'] {
    const question = this.reader.record(raw, 'menu[].confirm');
    const message = question && this.reader.text(question['message'], 'menu[].confirm.message', VIEW_LIMITS.question);
    const button = question && this.reader.text(question['button'], 'menu[].confirm.button', VIEW_LIMITS.label);
    return message === undefined || button === undefined ? undefined : { message, button };
  }
}
