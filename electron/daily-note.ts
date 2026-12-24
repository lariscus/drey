import * as fs from 'node:fs';
import * as path from 'node:path';
import { CLASSIC_ENTRY_PATTERN, DEFAULT_TEMPLATES_CONFIG, ENTRY_TEMPLATE_FILE, normalizeVaultDir } from '../shared/app-config';
import { dailyPathFor } from '../shared/daily';
import { entryPatternFrom } from '../shared/entry-compose';
import { i18n } from '../shared/i18n';
import { substitutePlaceholders } from '../shared/placeholders';
import { formatDate, formatDateTime, formatTime } from '../shared/timestamp';
import { AppConfigStore } from './app-config';
import { VaultManager } from './vault-manager';

/** Where daily notes are kept while a notes folder is chosen (ADR-0149); a folder left out is the device's. */
export interface DailyNotesHome {
  readonly vaultId: string;
  readonly root: string;
  readonly daily: string;
  readonly templates: string;
}

/** A day's note: its vault and its path there. */
export interface DailyNotePlace {
  readonly vaultId: string;
  readonly path: string;
}

/** The daily template's file name inside the templates folder. */
const DAILY_TEMPLATE_FILE = 'daily.md';

/**
 * The daily template's vault-relative path (req-480 c): `daily.md` in the
 * effective templates folder — the active workspace's `templates:`, else the
 * device's `templates.dir` (`AppConfigStore.get()` lays the one over the
 * other, req-600) — like the prompts and the entry block.
 */
export function dailyTemplatePath(templatesDir: string | undefined): string {
  return `${normalizeVaultDir(templatesDir, DEFAULT_TEMPLATES_CONFIG.dir)}/${DAILY_TEMPLATE_FILE}`;
}

/**
 * Written to `<templates>/daily.md` the first time a daily note is created
 * and no template exists yet -- the user then edits this file to change
 * how new daily notes look. Kept verbatim (placeholders NOT substituted)
 * when scaffolded; substituted only when a daily note is created from it.
 *
 * Placeholders: `{{date}}` (2026-09-05), `{{time}}` (14:32),
 * `{{datetime}}` (2026-09-05T14:32:00), `{{title}}` (same as date).
 */
const STARTER_DAILY_TEMPLATE = `---
title: "{{title}}"
created: "{{datetime}}"
updated: "{{datetime}}"
---

# {{date}}

## {{time}}
`;

/**
 * Creates and locates per-day "daily notes": where a quick capture lands
 * (`electron/quick-capture/`) and what its link opens in the editor.
 *
 * Kept out of `VaultManager` on purpose: `VaultManager` is vault
 * registration + raw path-guarded file IO with no note/frontmatter
 * knowledge, and template substitution is exactly that knowledge. Every
 * file this class creates is still written by `VaultManager` -- atomic,
 * and entered in the own-write ledger like any other app write.
 */
export class DailyNoteManager {
  /**
   * The app config supplies the daily folder (`daily.dir`) at call time,
   * so a hotkey press always uses the current setting.
   */
  constructor(
    private readonly vaultManager: VaultManager,
    private readonly appConfig: AppConfigStore,
    /**
     * Told which files a call created. The watcher takes them for the
     * app's own writes and stays silent, so the caller runs the change
     * round (indexes + file tree) itself.
     */
    private readonly onCreated: (vaultId: string, paths: readonly string[]) => void = () =>
      undefined,
    /** The notes folder; null = none is chosen, so the active vault has the daily notes. */
    private readonly notesFolder: () => DailyNotesHome | null = () => null,
  ) {}

  /** The vault, its root and the folders a daily note goes to now. A notes folder that is away is an error, never a reason to write elsewhere. */
  private home(): DailyNotesHome {
    const notes = this.notesFolder();
    const vaultId = this.vaultManager.getActiveVaultId();
    const root = this.vaultManager.getActiveVaultPath();
    if (notes === null && (!vaultId || !root)) {
      throw new Error(i18n.t('capture.no_workspace'));
    }
    const { daily, templates } = this.appConfig.get();
    return notes ?? { vaultId: vaultId!, root: root!, daily: daily.dir, templates: templates.dir };
  }

  /** Where the note of `dateStr` is or would be made; nothing is created. */
  placeOf(dateStr: string): DailyNotePlace {
    const { vaultId, daily } = this.home();
    return { vaultId, path: dailyPathFor(dateStr, daily) };
  }

  /** The same, only while the folder it lies in is there: rejects before anything is written for a drive that is away. */
  reachablePlaceOf(dateStr: string): DailyNotePlace {
    assertThere(this.home().root);
    return this.placeOf(dateStr);
  }

  /** The entry block for a daily note: `entry.md` of the templates folder the note's own template comes from, else the open workspace's, else the built-in one. */
  async entryPattern(): Promise<string> {
    const { vaultId, templates } = this.home();
    const active = this.vaultManager.getActiveVaultId();
    const places = [{ vaultId, templates }, ...(active === null || active === vaultId ? [] : [{ vaultId: active, templates: this.appConfig.get().templates.dir }])];
    for (const place of places) {
      const file = `${normalizeVaultDir(place.templates, DEFAULT_TEMPLATES_CONFIG.dir)}/${ENTRY_TEMPLATE_FILE}`;
      const found = await this.vaultManager.readFileIfPresent(file, place.vaultId);
      if (found !== null) {
        return entryPatternFrom(found.content);
      }
    }
    return CLASSIC_ENTRY_PATTERN;
  }

  /**
   * Vault-relative path (`<daily.dir>/2026/09/2026-09-05.md`) of today's
   * daily note, creating it -- plus the nested year/month folders and the
   * templates folder and a starter `<templates>/daily.md` -- if it doesn't
   * exist yet. Rejects if no vault is active or the vault folder is gone.
   */
  async ensureTodayNote(now: Date = new Date()): Promise<DailyNotePlace> {
    const { vaultId, path: notePath } = await this.ensureNote(formatDate(now), { now });
    return { vaultId, path: notePath };
  }

  /**
   * The one creation path of a daily note (req-680): the note of `dateStr`
   * (`YYYY-MM-DD`) in the notes folder, else the active vault, created from the daily template when
   * it does not exist -- what the quick capture and Pia's journal
   * (`ctx.vault.ensureDailyNote`, SDK 1.115) both call. `{{date}}` /
   * `{{title}}` use `dateStr`, `{{time}}` / `{{datetime}}` the wall clock.
   * `timeHeading: false` leaves out a template line that is only the
   * `{{time}}` heading: a note created for the journal opens no empty time
   * section (the quick capture keeps it, it is where the owner types).
   * Opens no tab; the caller is told what was created (`onCreated`).
   */
  async ensureNote(
    dateStr: string,
    opts: { readonly now?: Date; readonly timeHeading?: boolean } = {},
  ): Promise<DailyNotePlace & { readonly created: boolean }> {
    const { vaultId, root, daily, templates } = this.home();
    assertThere(root);
    const when = atDate(dateStr, opts.now ?? new Date());

    const relativePath = dailyPathFor(dateStr, daily);
    const absolutePath = path.join(root, ...relativePath.split('/'));

    if (await isThere(absolutePath)) {
      return { vaultId, path: relativePath, created: false };
    }

    const created: string[] = [];
    let template = await this.readTemplate(vaultId, templates);
    if (template === null) {
      // First run for this vault: drop a starter template the user can
      // edit, and use it for this note.
      template = STARTER_DAILY_TEMPLATE;
      const templatePath = dailyTemplatePath(templates);
      await this.vaultManager.writeFile(templatePath, template, vaultId);
      created.push(templatePath);
    }
    if (opts.timeHeading === false) {
      template = withoutTimeHeading(template);
    }

    // Creates the nested `<daily.dir>/<year>/<month>/` folders on the way.
    await this.vaultManager.writeFile(relativePath, applyPlaceholders(template, when), vaultId);
    created.push(relativePath);
    this.onCreated(vaultId, created);
    return { vaultId, path: relativePath, created: true };
  }

  /**
   * The Markdown a fresh daily note for `dateStr` (`YYYY-MM-DD`) would
   * start from, WITHOUT touching the filesystem: the current
   * `<templates>/daily.md` (or the in-memory starter if the vault has none
   * yet -- deliberately not scaffolded here, this call must stay
   * side-effect free) with placeholders substituted. `{{date}}` /
   * `{{title}}` use `dateStr`; `{{time}}` / `{{datetime}}` use the current
   * wall-clock time, since the note is being written now even when
   * backdated from the calendar. Rejects if no vault is active or the date
   * is malformed.
   */
  async noteContentFor(dateStr: string): Promise<string> {
    const { vaultId, templates } = this.home();
    const when = atDate(dateStr, new Date());
    const template = (await this.readTemplate(vaultId, templates)) ?? STARTER_DAILY_TEMPLATE;
    return applyPlaceholders(template, when);
  }

  /** The vault's `<templates>/daily.md`, or null when it has none; rejects when it is there and cannot be read. */
  private async readTemplate(vaultId: string, templates: string): Promise<string | null> {
    return (await this.vaultManager.readFileIfPresent(dailyTemplatePath(templates), vaultId))?.content ?? null;
  }
}

function assertThere(root: string): void {
  if (!fs.existsSync(root)) {
    throw new Error(i18n.t('capture.folder_gone', { folder: root }));
  }
}

/** Whether a file is at `absolutePath`; rejects when that cannot be told, as below a folder that cannot be read. */
async function isThere(absolutePath: string): Promise<boolean> {
  try {
    await fs.promises.stat(absolutePath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** `dateStr` (`YYYY-MM-DD`) at the wall-clock time of `now`; rejects anything that is not such a date. */
function atDate(dateStr: string, now: Date): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) {
    throw new Error(`Not a YYYY-MM-DD date: ${dateStr}`);
  }
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
  );
}

/** The template without a line that is only the `{{time}}` heading (`## {{time}}`), req-680. */
export function withoutTimeHeading(template: string): string {
  return template.replace(/^#{1,6}[ \t]+\{\{time\}\}[ \t]*(\r?\n|$)/gm, '');
}

/** Substitutes the daily-note placeholders. `{{title}}` is the date here. */
function applyPlaceholders(template: string, now: Date): string {
  return substitutePlaceholders(template, {
    date: formatDate(now),
    time: formatTime(now),
    datetime: formatDateTime(now),
    title: formatDate(now),
  });
}
