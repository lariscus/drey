/**
 * The news of the parts of Drey Service as notifications: each `id` once, one per `tag`, also over a restart of this
 * process ({@link NoticeStore}). What a part lists at the very first look at it is only remembered. Of many new ones at
 * one look the newest few are shown and the others count as told: the dot of the icon says that something waits. A
 * click opens Drey where the notice says.
 */
import type { ServiceNotice, ServicePartView } from '../../shared/plugin-api/service-view';
import type { DreyLauncher } from './drey-launcher';
import { hashOf, keepLast, RECORD_LIMITS, type NoticeRecord, type NoticeStore } from './notice-record';

/** The notifications of the operating system. */
export interface NoticeBoard {
  /** Called once, when a part first has news to report, before any `show`. `clicked` gets every click, also on a notification of an earlier run; null for one it cannot tell. */
  prepare(clicked: (id: string | null) => void): void;
  /** One with the same `id` is replaced. */
  show(id: string, notice: Pick<ServiceNotice, 'title' | 'body'>): ShownNotice;
}

export interface ShownNotice {
  close(): void;
}

/** So many notifications of a part come at one look. */
export const AT_ONCE = 3;

export class PartNotices {
  private readonly record: NoticeRecord;
  /** Those of this run, by id. */
  private readonly shown = new Map<string, ShownNotice>();
  /** Clicked and opened: the system may tell a click twice. A new notification of the same id is another. */
  private readonly opened = new Set<string>();
  private prepared = false;
  private changed = false;

  constructor(
    private readonly board: NoticeBoard,
    private readonly drey: Pick<DreyLauncher, 'open'>,
    private readonly store: NoticeStore,
  ) {
    this.record = store.read();
  }

  /** What the parts show now. */
  look(views: Readonly<Record<string, ServicePartView>>): void {
    for (const [part, { notices }] of Object.entries(views)) {
      if (notices !== undefined) {
        this.prepare();
        this.take(part, notices);
      }
    }
    this.save();
  }

  private save(): void {
    if (this.changed) {
      this.changed = false;
      this.store.save(this.record);
    }
  }

  private prepare(): void {
    if (!this.prepared) {
      this.prepared = true;
      this.board.prepare((id) => this.clicked(id));
    }
  }

  private take(part: string, notices: readonly ServiceNotice[]): void {
    const isFirst = !this.record.told.has(part);
    const fresh = this.remember(part, notices);
    if (isFirst) {
      return;
    }
    const newestOfTag = fresh.filter(({ tag }, at) => fresh.findIndex((other) => other.tag === tag) === at);
    // The newest comes last, so it lies on top.
    for (const notice of newestOfTag.slice(0, AT_ONCE).reverse()) {
      this.show(part, notice);
    }
  }

  /** Those not told before; from now on they are. */
  private remember(part: string, notices: readonly ServiceNotice[]): readonly ServiceNotice[] {
    const { told } = this.record;
    const ids = told.get(part) ?? new Set<string>();
    this.changed ||= !told.has(part);
    told.set(part, ids);
    keepLast(told, RECORD_LIMITS.parts);
    const fresh = notices.filter(({ id }) => {
      const hash = hashOf(id);
      const isNew = !ids.delete(hash);
      ids.add(hash);
      return isNew;
    });
    keepLast(ids, RECORD_LIMITS.told);
    this.changed ||= fresh.length > 0;
    return fresh;
  }

  private show(part: string, { tag, title, body, open }: ServiceNotice): void {
    const { standing } = this.record;
    const id = hashOf(part, tag);
    this.close(id);
    this.opened.delete(id);
    standing.set(id, { part, ...(open === undefined ? {} : { open }) });
    this.shown.set(id, this.board.show(id, { title, ...(body === undefined ? {} : { body }) }));
    for (const oldest of [...standing.keys()].slice(0, Math.max(0, standing.size - RECORD_LIMITS.standing))) {
      this.close(oldest);
    }
    this.changed = true;
  }

  private close(id: string): void {
    this.shown.get(id)?.close();
    this.shown.delete(id);
    this.record.standing.delete(id);
  }

  private clicked(id: string | null): void {
    if (id !== null && this.opened.has(id)) {
      return;
    }
    const target = id === null ? undefined : this.record.standing.get(id);
    if (id !== null) {
      this.opened.add(id);
      keepLast(this.opened, RECORD_LIMITS.standing);
      this.shown.delete(id);
      this.changed ||= this.record.standing.delete(id);
      this.save();
    }
    this.drey.open(target?.open === undefined ? undefined : { part: target.part, open: target.open });
  }
}
