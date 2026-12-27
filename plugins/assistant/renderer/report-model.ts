/**
 * One report that waits for its place, or an answer the owner saves as a note: what the card shows and what its clicks
 * do. It lives for the session, beside the drawn cards, so what he typed stays when the chat is drawn again; the report
 * itself is in the chat's note. The place and the text are judged in main (`main/report-filing.ts`). No DOM.
 */
import type { FilingFolder, FilingPlace, FilingState } from '../../../shared/plugin-api';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import { folderOf, nameOf, pathIn, REPORT_IPC, type ReportFiled, type ReportLook, type ReportRef } from '../shared/report.js';

export type ReportModelApi = Pick<DreyPluginApi, 'backend' | 'documents' | 'i18n'>;

/** `shut`: nothing is shown (an answer nobody saves yet); `over`: settled in the chat, whose own line then stands here. */
export type ReportPhase = 'shut' | 'loading' | 'ready' | 'busy' | 'filed' | 'over';

/** The folder of a place that is in no list yet: the note brings it along. */
export interface FolderChoice extends FilingFolder {
  readonly suggested: boolean;
  readonly fresh: boolean;
}

const sameFolder = (a: Pick<FilingFolder, 'vaultId' | 'path'>, b: Pick<FilingFolder, 'vaultId' | 'path'>): boolean => a.vaultId === b.vaultId && a.path.toLowerCase() === b.path.toLowerCase();

export class ReportModel {
  phase: ReportPhase = 'shut';
  look: ReportLook | null = null;
  folder: Pick<FilingFolder, 'vaultId' | 'path'> = { vaultId: '', path: '' };
  name = '';
  state: FilingState = 'free';
  /** What went otherwise at the last click, in the owner's words. */
  problem: string | null = null;
  /** Where the note is, once it is filed. */
  filed: FilingPlace | null = null;
  private readonly listeners = new Set<() => void>();
  /** Counts the looks at a name: only the newest one counts. */
  private looks = 0;

  constructor(
    private readonly api: ReportModelApi,
    readonly ref: ReportRef,
    /** The chat's note changed: whoever shows the chat reads it again. */
    private readonly settled: () => void,
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** An answer of the chat, not a report the model handed over: its words stand there already. */
  get answer(): boolean {
    return !('id' in this.ref.at);
  }

  /** Shows the question; a second call changes nothing. */
  async open(): Promise<void> {
    if (this.phase !== 'shut') {
      return;
    }
    this.phase = 'loading';
    this.changed();
    try {
      const look = (await this.api.backend.invoke(REPORT_IPC.look, { ...this.ref, near: this.openNote() })) as ReportLook | null;
      if (look === null) {
        this.over();
        return;
      }
      this.look = look;
      this.folder = { vaultId: look.place.vaultId, path: folderOf(look.place.path) };
      this.name = nameOf(look.place.path);
      this.phase = 'ready';
      await this.judge();
    } catch (error) {
      this.phase = 'ready';
      this.problem = ipcErrorMessage(error);
    }
    this.changed();
  }

  /** Cancel of an answer nobody saves after all. */
  shut(): void {
    this.phase = 'shut';
    this.problem = null;
    this.changed();
  }

  /** The folders to choose from, the suggested one first. */
  folders(): readonly FolderChoice[] {
    if (this.look === null) {
      return [];
    }
    const { place, folders } = this.look;
    const at = { vaultId: place.vaultId, path: folderOf(place.path) };
    const known = folders.find((one) => sameFolder(one, at));
    const vault = known?.vault ?? folders.find((one) => one.vaultId === at.vaultId)?.vault ?? at.vaultId;
    return [
      { ...(known ?? { ...at, vault }), suggested: true, fresh: known === undefined },
      ...folders.filter((one) => one !== known).map((one) => ({ ...one, suggested: false, fresh: false })),
    ];
  }

  chosen(): FolderChoice | null {
    return this.folders().find((one) => sameFolder(one, this.folder)) ?? null;
  }

  async pick(folder: Pick<FilingFolder, 'vaultId' | 'path'>): Promise<void> {
    this.folder = { vaultId: folder.vaultId, path: folder.path };
    await this.judge();
    this.changed();
  }

  async rename(name: string): Promise<void> {
    this.name = name;
    await this.judge();
    this.changed();
  }

  /** Whether the first button does something now. */
  mayFile(): boolean {
    return this.phase === 'ready' && this.look !== null && (this.state === 'free' || this.state === 'taken');
  }

  async file(): Promise<void> {
    if (!this.mayFile()) {
      return;
    }
    const { look, state } = this;
    await this.click(async () => {
      const done = (await this.api.backend.invoke(REPORT_IPC.file, {
        ...this.ref,
        place: this.place(),
        add: state === 'taken',
        told: { private: look!.private, foreign: look!.foreign },
      })) as ReportFiled;
      this.took(done);
    });
  }

  async keep(): Promise<void> {
    if (this.phase !== 'ready') {
      return;
    }
    await this.click(async () => {
      await this.api.backend.invoke(REPORT_IPC.keep, this.ref);
      this.over();
    });
  }

  private async click(run: () => Promise<void>): Promise<void> {
    this.phase = 'busy';
    this.problem = null;
    this.changed();
    try {
      await run();
    } catch (error) {
      this.problem = ipcErrorMessage(error);
    }
    if (this.phase === 'busy') {
      this.phase = 'ready';
    }
    this.changed();
  }

  private took(done: ReportFiled): void {
    const { t } = this.api.i18n;
    switch (done.kind) {
      case 'filed':
        this.filed = done.place;
        this.problem = done.unrecorded === true ? t('assistant.report.unrecorded') : null;
        this.phase = 'filed';
        this.settled();
        return;
      case 'gone':
        this.over();
        return;
      case 'moved':
        this.state = done.state;
        this.problem = done.state === 'free' ? t('assistant.report.no_longer') : null;
        return;
      case 'told':
        this.look = { ...this.look!, ...done.reads };
        this.problem = t('assistant.report.read_more');
        return;
      case 'declined':
        this.problem = t('assistant.report.declined');
        return;
      case 'unsaved':
        this.problem = t('assistant.report.unsaved');
        return;
      case 'failed':
        this.problem = t('assistant.report.failed', { reason: done.error });
    }
  }

  private over(): void {
    this.phase = 'over';
    this.changed();
    this.settled();
  }

  private place(): FilingPlace {
    return { vaultId: this.folder.vaultId, path: pathIn(this.folder.path, this.name) };
  }

  /** What stands where the note would go now. An answer to an earlier name is dropped. */
  private async judge(): Promise<void> {
    const look = ++this.looks;
    this.problem = null;
    const state = this.name.trim() === '' ? 'invalid' : await (this.api.backend.invoke(REPORT_IPC.check, { ...this.ref, place: this.place() }) as Promise<FilingState>);
    if (look === this.looks) {
      this.state = state;
    }
  }

  /** The note in front, whose folder an answer is offered. */
  private openNote(): FilingPlace | null {
    const open = this.api.documents.active();
    return open !== null && open.kind === 'text' && open.vaultId !== null && open.vaultId !== undefined ? { vaultId: open.vaultId, path: open.path } : null;
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
