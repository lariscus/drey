import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { MessageKey } from '../../../shared/i18n';
import type { SkillInTab, SkillPlace } from '../../../shared/ipc/skills';
import { comparableText, hidesText, isTooLong, parseSkill, sameSkillFiles, sameSkillText } from '../../../shared/skills';
import { ChangesService } from '../changes';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { EditorService } from '../services/editor.service';
import { docKey, isDirty, type OpenDoc } from '../services/open-doc';
import { OpenDocsStore } from '../services/open-docs.store';
import { ToastService } from '../states';
import { WorkspaceService } from '../workspace';

/** The Assistant's command that opens a new chat with a draft on it. */
export const TRY_SKILL_COMMAND = 'assistant.trySkill';

/** What the line above an open skill says, judged against the text in the tab. */
export interface SkillShown extends SkillInTab {
  /** `changed`: a version is in use, and the text in the tab or a file beside it is another one. */
  readonly state: 'draft' | 'in-use' | 'changed';
}

/**
 * The skills among the open notes (ADR-0181): which tab holds one, what of it is in use, and the owner's press. Main
 * keeps the version in use; this side only compares it with the text he looks at.
 */
@Injectable({ providedIn: 'root' })
export class SkillsService {
  private readonly editor = inject(EditorService);
  private readonly store = inject(OpenDocsStore);
  private readonly changes = inject(ChangesService);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly keys = inject(KeybindingService);
  private readonly workspaces = inject(WorkspaceService);
  /** Per tab key: the skill, or null for a note that is none. */
  private readonly tabs = signal<ReadonlyMap<string, SkillInTab | null>>(new Map());
  private readonly running = new Set<Promise<unknown>>();
  /** Tab keys that are asked about now, so that one opening is one question. */
  private readonly asking = new Set<string>();

  readonly pressing = signal(false);
  /** The tabs that hold a skill. */
  readonly skillTabs = computed(() => [...this.tabs()].flatMap(([key, skill]) => (skill?.kind === 'skill' ? [key] : [])).join('\n'));

  private readonly notes = computed(() => this.editor.openDocs().filter(isNote));
  private readonly noteKeys = computed(() => this.notes().map(({ key }) => key).join('\n'));

  constructor() {
    // For as long as the window lives, as this service does.
    window.dreyApi?.onSkillsChanged?.(() => this.readAll());
    window.dreyApi?.onVaultChanged?.((push) => this.readAll(push.vaultId));
    // Another Drey on the same folder tells nobody here what it put into use.
    window.addEventListener('focus', () => this.readAll());
    effect(() => {
      this.noteKeys();
      untracked(() => this.follow());
    });
    effect(() => {
      this.workspaces.state();
      untracked(() => this.readAll());
    });
    effect(() => {
      const named = this.notes().flatMap((doc) => (this.tabs().get(doc.key)?.kind === 'skill' ? [{ doc, name: parseSkill(doc.path, doc.bufferContent).name }] : []));
      untracked(() => named.filter(({ doc, name }) => doc.name !== name).forEach(({ doc, name }) => this.store.patch(doc.key, { name })));
    });
  }

  /** The skill of a tab as it stands against its text; null: the tab holds none. */
  of(key: string | null): SkillShown | null {
    const skill = key === null ? undefined : this.tabs().get(key);
    const doc = key === null ? null : this.editor.docFor(key);
    if (skill === undefined || skill === null || doc === null) {
      return null;
    }
    const { version } = skill;
    return { ...skill, state: version === null ? 'draft' : sameSkillText(version.text, doc.bufferContent) && sameSkillFiles(version.files, skill.files) ? 'in-use' : 'changed' };
  }

  /**
   * Puts the text he looked at when he pressed into use. It is saved first; a text that is another one after that, in
   * the tab or in the file, is not put into use. What only the source shows is shown before it can be.
   */
  async use(key: string): Promise<void> {
    const at = this.of(key);
    const doc = this.editor.docFor(key);
    if (at === null || doc === null || this.pressing() || this.refused(key, doc)) {
      return;
    }
    const seen = doc.bufferContent;
    this.pressing.set(true);
    try {
      const text = await this.savedText(key);
      const now = this.editor.docFor(key);
      if (now !== null && (!sameSkillText(now.bufferContent, seen) || (text !== null && !sameSkillText(text, seen)))) {
        this.say('skill_tab.use.changed');
        return;
      }
      if (text === null) {
        return;
      }
      const outcome = await window.dreyApi!.useSkillVersion({ vaultId: at.vaultId, path: at.path }, { text, files: at.files });
      if (outcome.kind === 'changed') {
        await this.editor.reloadFromVaultChange(at.vaultId, [at.path]);
      }
      if (outcome.kind !== 'done') {
        this.say(REFUSED[outcome.kind]);
      }
      await this.read(key, at);
    } catch (error) {
      this.toasts.show({ text: this.i18n.t('skill_tab.use.failed', { reason: error instanceof Error ? error.message : String(error) }), kind: 'error' });
    } finally {
      this.pressing.set(false);
    }
  }

  /** Whether the Assistant is there to try a draft with. */
  canTry(): boolean {
    this.keys.all();
    return this.keys.has(TRY_SKILL_COMMAND);
  }

  /** A new chat with the text of this tab on it, for that chat alone; nothing is put into use by it. */
  async tryInChat(key: string): Promise<void> {
    const skill = this.of(key);
    if (skill !== null && this.tooLong(key)) {
      this.say('skill_tab.use.too_long');
      return;
    }
    if (skill !== null && (await this.savedText(key)) !== null) {
      this.keys.run(TRY_SKILL_COMMAND, { vaultId: skill.vaultId, path: skill.path });
    }
  }

  /** The text of the tab once file and tab are the same; null: it could not be saved, or he typed on meanwhile. */
  async savedText(key: string): Promise<string | null> {
    const before = this.editor.docFor(key);
    if (before !== null && isDirty(before)) {
      await this.editor.save({ key });
    }
    const doc = this.editor.docFor(key);
    return doc === null || isDirty(doc) || doc.diskChanged === true ? null : doc.savedContent;
  }

  /** Resolves when nothing is being read any more. */
  async idle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  /** Before anything is saved: a text no model could read whole, or one whose view hides a part of it. */
  private refused(key: string, doc: OpenDoc): boolean {
    if (this.tooLong(key)) {
      this.say('skill_tab.use.too_long');
      return true;
    }
    if (doc.viewMode === 'source' || !hidesText(parseSkill(doc.path, doc.bufferContent).body)) {
      return false;
    }
    this.editor.restoreViewMode('source', key);
    this.say('skill_tab.use.hidden');
    return true;
  }

  private tooLong(key: string): boolean {
    const doc = this.editor.docFor(key);
    return doc !== null && isTooLong(parseSkill(doc.path, doc.bufferContent).body);
  }

  private say(sentence: MessageKey): void {
    this.toasts.show({ text: this.i18n.t(sentence), kind: 'error' });
  }

  private follow(): void {
    const open = new Set(this.notes().map(({ key }) => key));
    const known = this.tabs();
    if ([...known.keys()].some((key) => !open.has(key))) {
      this.tabs.set(new Map([...known].filter(([key]) => open.has(key))));
      [...known.keys()].filter((key) => !open.has(key)).forEach((key) => this.changes.compareWith(key, null));
    }
    for (const { key, vaultId, path } of this.notes()) {
      if (!known.has(key) && !this.asking.has(key)) {
        this.track(this.read(key, { vaultId: vaultId!, path }));
      }
    }
  }

  private readAll(vaultId?: string): void {
    this.notes()
      .filter((doc) => vaultId === undefined || doc.vaultId === vaultId)
      .forEach(({ key, vaultId: vault, path }) => this.track(this.read(key, { vaultId: vault!, path })));
  }

  private async read(key: string, at: SkillPlace): Promise<void> {
    this.asking.add(key);
    try {
      const skill = (await window.dreyApi?.skillInTab?.(at)) ?? null;
      if (this.editor.docFor(key) === null) {
        return;
      }
      const version = skill?.version ? { ...skill.version, text: comparableText(skill.version.text) } : null;
      this.tabs.update((tabs) => new Map(tabs).set(key, skill === null ? null : { ...skill, version }));
      this.changes.compareWith(key, version === null ? null : { text: version.text, pressedAt: version.pressedAt });
    } finally {
      this.asking.delete(key);
    }
  }

  private track(work: Promise<unknown>): void {
    const run: Promise<unknown> = work.catch(() => undefined).finally(() => this.running.delete(run));
    this.running.add(run);
  }
}

const REFUSED = { changed: 'skill_tab.use.changed', gone: 'skill_tab.use.gone', 'too-long': 'skill_tab.use.too_long' } as const;

/** A Markdown note of a vault. */
const isNote = (doc: OpenDoc): boolean => doc.kind === 'text' && doc.vaultId !== null && doc.vaultId !== '' && doc.external !== true && /\.md$/i.test(doc.path);

/** The tab a skill's file is or would be open in. */
export const skillKey = (at: SkillPlace): string => docKey(at.vaultId, at.path);
