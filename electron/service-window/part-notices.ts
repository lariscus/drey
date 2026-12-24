/**
 * The news of the parts of Drey Service as notifications: each `id` once, one per `tag`. What a part lists at the first
 * look at it is only remembered, so that a new process of the icon does not tell everything again. A click opens Drey
 * where the notice says.
 */
import type { ServiceNotice, ServicePartView } from '../../shared/plugin-api/service-view';
import type { DreyLauncher } from './drey-launcher';

/** The notifications of the operating system. */
export interface NoticeBoard {
  /** Called once, before the first notice: only now is there a part that has news. */
  prepare(): void;
  show(notice: Pick<ServiceNotice, 'title' | 'body'>, clicked: () => void): ShownNotice;
}

export interface ShownNotice {
  close(): void;
}

/** So many ids of a part are remembered; those it still lists are never among the forgotten ones. */
const REMEMBERED = 1_000;
/** So many notifications stay; above it the oldest is closed. */
const STANDING = 50;

export class PartNotices {
  /** By part, the ids told so far, the ones listed last at the end. */
  private readonly told = new Map<string, Set<string>>();
  /** By part and tag. */
  private readonly standing = new Map<string, ShownNotice>();
  private prepared = false;

  constructor(
    private readonly board: NoticeBoard,
    private readonly drey: Pick<DreyLauncher, 'open'>,
  ) {}

  /** What the parts show now. */
  look(views: Readonly<Record<string, ServicePartView>>): void {
    for (const [part, { notices }] of Object.entries(views)) {
      if (notices !== undefined) {
        this.prepare();
      }
      this.take(part, notices ?? []);
    }
  }

  private prepare(): void {
    if (!this.prepared) {
      this.prepared = true;
      this.board.prepare();
    }
  }

  private take(part: string, notices: readonly ServiceNotice[]): void {
    const before = this.told.get(part);
    const told = before ?? new Set<string>();
    this.told.set(part, told);
    for (const notice of notices) {
      const isNew = !told.delete(notice.id);
      told.add(notice.id);
      if (isNew && before !== undefined) {
        this.show(part, notice);
      }
    }
    for (const id of [...told].slice(0, Math.max(0, told.size - REMEMBERED))) {
      told.delete(id);
    }
  }

  private show(part: string, { tag, title, body, open }: ServiceNotice): void {
    const key = `${part} ${tag}`;
    this.close(key);
    const shown = this.board.show({ title, ...(body === undefined ? {} : { body }) }, () => {
      if (this.standing.get(key) === shown) {
        this.standing.delete(key);
      }
      this.drey.open(open === undefined ? undefined : { part, open });
    });
    this.standing.set(key, shown);
    const [oldest] = this.standing.keys();
    if (this.standing.size > STANDING && oldest !== undefined) {
      this.close(oldest);
    }
  }

  private close(key: string): void {
    this.standing.get(key)?.close();
    this.standing.delete(key);
  }
}
