/**
 * The template_* plugin tools (SDK 1.14): the model manages the vault's
 * template library — the configured `templates.dir` (default `templates/`)
 * — directly: list, read, write, delete. Writes and deletes ride the
 * announced vault round, so the slash menu and the
 * template picker pick the change up immediately (the library reloads on
 * every `vault:changed`).
 *
 * The tier is its own tool group (`tools.templates`, ADR-0063). Its write rule defaults to `auto`:
 * template files are small structural content outside the tag index (never user notes);
 * set to `confirm`, a write is shown in the shared diff first (the `confirm` port). A template is a note too, so the right
 * to notes of the profile holds as well, and the stricter of both decides ({@link templateRule}). A delete, and a write of a
 * conversation that read *Private* (ADR-0141 rule 3, `asks`), are always asked.
 *
 * Guards are baked into the pure path resolver: names may carry
 * subfolders (a folder in the template picker), `..`/absolute escapes
 * are refused, the prompts folder (`templates.promptsDir`, by default
 * `<templates>/prompts`) is reserved for the prompt files of the slash
 * composer's `/` menu (req-537) and left out of the listing, and `daily.md` (the
 * daily-note seed) can be overwritten but never deleted.
 *
 * Handlers never throw — errors return as text so the model can
 * self-correct (the live-edit convention); a cancellation of the ask is
 * the one exception and rejects as an abort.
 */
import type { ToolSpec } from '../../../shared/llm';
import { linkedPictures } from '../../../shared/drawn-pictures';
import type { MainAppSettings } from '../../../shared/plugin-api';
import { nobodyToAsk } from '../../../shared/vault-tools';

type VaultWriteMode = MainAppSettings['tools']['vault']['write'];

/** The daily-note seed template — user-deletable, agent-refused. */
export const DAILY_TEMPLATE_FILE = 'daily.md';

/** The prompts folder's default name under the template folder (`DEFAULT_TEMPLATES_CONFIG.promptsDir`). */
export const PROMPTS_SUBDIR = 'prompts';

/** The configured prompts folder, normalized; `<templates>/prompts` when none is given. */
export function normalizePromptsDir(templatesDir: string, promptsDir: string | undefined): string {
  const cleaned = (promptsDir ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return cleaned === '' ? `${templatesDir}/${PROMPTS_SUBDIR}` : cleaned;
}

/** Whether a vault-relative path lies inside the prompts folder (case-blind, as Windows paths are). */
function inPromptsDir(path: string, promptsDir: string): boolean {
  return path.toLowerCase().startsWith(`${promptsDir.toLowerCase()}/`);
}

/** Row cap for one `template_list` result. */
const LIST_MAX = 200;

/** Body cap for one `template_read` result (characters). */
const READ_MAX = 20_000;

/** The vault-relative template folder, normalized: forward slashes, no edges. */
export function normalizeTemplateDir(dir: string | undefined): string {
  const cleaned = (dir ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return cleaned === '' ? 'templates' : cleaned;
}

/** `resolveTemplate`'s outcome: a vault-relative path, or why the name was refused. */
export type ResolvedTemplate = { path: string } | { refused: string };

/**
 * Resolves a model-supplied template name to a vault-relative path under
 * the template folder. A missing `.md` suffix is appended (the library
 * only lists Markdown); subfolders are allowed and become categories.
 */
export function resolveTemplate(
  templatesDir: string | undefined,
  name: string,
  promptsDir?: string,
): ResolvedTemplate {
  const dir = normalizeTemplateDir(templatesDir);
  const normalized = (name ?? '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (/^[a-zA-Z]:/.test(normalized)) {
    return { refused: `"${name}" is not a name inside the template folder — pass a relative name like "meeting-notes".` };
  }
  const segments = normalized.split('/').filter((s) => s !== '' && s !== '.');
  if (segments.length === 0) {
    return { refused: 'The template name is empty.' };
  }
  if (segments.some((s) => s === '..')) {
    return { refused: `"${name}" escapes the template folder.` };
  }
  const last = segments.length - 1;
  if (!segments[last].toLowerCase().endsWith('.md')) {
    segments[last] = `${segments[last]}.md`;
  }
  const path = `${dir}/${segments.join('/')}`;
  const prompts = normalizePromptsDir(dir, promptsDir);
  if (inPromptsDir(path, prompts)) {
    return {
      refused: `"${prompts}/" is reserved for the prompt files (a "# Title" / "> Description" header, run from the / menu) — use a different folder.`,
    };
  }
  return { path };
}

/** {@link resolveTemplate} as a place to judge; null: the name is refused. */
export function templateAt(folders: { readonly dir?: string; readonly promptsDir?: string } | undefined, name: string): string | null {
  const resolved = resolveTemplate(folders?.dir, name, folders?.promptsDir);
  return 'path' in resolved ? resolved.path : null;
}

/** The sorted template paths a flat `.md` listing carries under the folder. */
export function templatePathsInDir(
  templatesDir: string | undefined,
  files: readonly string[],
  promptsDir?: string,
): string[] {
  const dir = normalizeTemplateDir(templatesDir);
  const prefix = `${dir}/`;
  const prompts = normalizePromptsDir(dir, promptsDir);
  return files
    .filter((f) => f.startsWith(prefix) && f.toLowerCase().endsWith('.md') && !inPromptsDir(f, prompts))
    .sort((a, b) => a.localeCompare(b));
}

/** One change the owner is asked about, and what the conversation read that made it a question. */
export interface TemplateChange {
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly reason?: 'private-read';
  readonly foreign?: readonly string[];
}

/** Whether a template may be changed, and unasked: what the right to notes and the group's own rule both allow. */
export function templateRule({ vault, templates }: MainAppSettings['tools']): VaultWriteMode {
  return vault.write === 'off' ? 'off' : vault.write === 'confirm' ? 'confirm' : templates.write;
}

const READ_ONLY = 'Error: the profile that answers may not change notes, and a template is one. Nothing was changed. Say what is left to do.';

/** What the tools need from the host; built from the plugin context per ask. */
export interface TemplateToolsPort {
  /** The configured template folder (vault-relative), e.g. `templates`. */
  templatesDir(): string | undefined;
  /** The configured prompts folder (req-527); absent: `<templates>/prompts`. */
  promptsDir?(): string | undefined;
  /** Flat walk of the vault's `.md` files (the library listing + existence check). */
  listMarkdownFiles(): Promise<readonly string[]>;
  read(path: string): Promise<string>;
  /** The text a change replaces, unsaved words of the open tab included; absent: {@link read}. */
  current?(path: string): Promise<string>;
  /** Announced write — the templates UI reloads on the same round. */
  writeAnnounced(path: string, content: string): Promise<unknown>;
  /** Announced delete to the recycle bin; resolves `true` when trashed. */
  remove(path: string): Promise<boolean>;
  /** D-274: why a change at `path` would land outside the vault (a folder link); null or absent: it lands inside. */
  landingRefusal?(path: string): Promise<string | null>;
  /** How far a change may go now ({@link templateRule}); absent: a write is asked where there is `confirm`. */
  rule?(): VaultWriteMode;
  /** Asks the user about one change before it is applied. */
  confirm?: ((request: TemplateChange, signal?: AbortSignal) => Promise<boolean>) | null;
  /** ADR-0071: the confirm a delete always waits for, whatever the write rule — and rule 3's ask (absent: `confirm`). */
  confirmDelete?: (request: TemplateChange, signal?: AbortSignal) => Promise<boolean>;
  /** ADR-0141 rule 3: whether a change at `path` is asked because the conversation read *Private*; absent: never. */
  asks?(path: string): Promise<boolean>;
  /** ADR-0152: the sources of text from others the conversation read; while there is one, every change is asked. */
  foreign?(): readonly string[];
  /**
   * The one access point (ADR-0141): why the turn's reader may not read (`reading`) or change a template at `path` — a
   * *Deny* folder, or *Private* without the flag; null when it may. Absent: outside a workspace, nothing is judged.
   */
  judge?(path: string, reading: boolean): Promise<string | null>;
}

/** The tool bundle one ask carries: specs for the wire, names for dispatch. */
export interface TemplateTools {
  specs: readonly ToolSpec[];
  names: ReadonlySet<string>;
  /**
   * Runs one tool. The `signal` is the ask's cancellation (SDK 1.36):
   * the confirm dialogs race against it and reject with an
   * `AbortError`-shaped error; the quick library queries do not wait on
   * anything and need no race.
   */
  run(name: string, argsJson: string, signal?: AbortSignal): Promise<string>;
}

function parseArgs(argsJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Falls through to the shared malformed-args error.
  }
  throw new Error(`Could not parse arguments: ${argsJson}`);
}

/**
 * Races one confirm wait against the ask's cancellation signal: an abort
 * rejects with the `AbortError` shape (the dialog itself stays open
 * until answered — it has no dismiss seam; the raced answer is
 * discarded). Mirrors `raceSignal` in the base write tools.
 */
function raceSignal<T>(wait: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) {
    return wait;
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void =>
      reject(Object.assign(new Error('Generation cancelled.'), { name: 'AbortError' }));
    const detach = (): void => signal.removeEventListener('abort', onAbort);
    if (signal.aborted) {
      onAbort();
      // The raced wait's eventual outcome is discarded; swallow it so it
      // does not surface as an unhandled rejection.
      void wait.catch(() => undefined);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    void wait.then(
      (value) => {
        detach();
        resolve(value);
      },
      (err) => {
        detach();
        reject(err);
      },
    );
  });
}

function nameArg(args: Record<string, unknown>): string {
  const name = args['name'];
  return typeof name === 'string' ? name : '';
}

function buildSpecs(dir: string): readonly ToolSpec[] {
  return [
    {
      name: 'template_list',
      description:
        `List the templates in the owner's template library (the \`${dir}/\` folder of the ` +
        'active vault). One vault-relative path per line. Templates are reusable Markdown ' +
        'blocks the owner inserts into notes via the slash menu or Mod+T. ' +
        'Call this before creating a template so you do not duplicate one, and to ' +
        'find fitting names and categories.',
      again: true,
      parameters: { type: 'object', properties: {} },
    },
    {
      name: 'template_read',
      description:
        "Read one template's Markdown source from the library. Pass \"name\" relative to " +
        'the library root, subfolders allowed, ".md" optional, e.g. "meeting-notes" or ' +
        '"meetings/retro".',
      again: true,
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The template name, e.g. "meetings/retro".' },
        },
        required: ['name'],
      },
    },
    {
      name: 'template_write',
      description:
        `Create or replace one template in the owner's template library (the \`${dir}/\` ` +
        'folder). Pass "name" (relative to the library root; subfolders become categories ' +
        'in the template picker, ".md" is appended when missing), "content" (the FULL ' +
        'Markdown body) and "overwrite" (REQUIRED boolean: false creates only and fails ' +
        'when the template exists; true replaces an existing template). The content may ' +
        'use the placeholders {{date}}, {{time}}, {{datetime}} and {{title}}, which the ' +
        'app substitutes when the template is inserted.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The template name, e.g. "meetings/retro".' },
          content: { type: 'string', description: 'The full Markdown body of the template.' },
          overwrite: {
            type: 'boolean',
            description:
              'false (default): create only, fails when a template with this name exists. ' +
              'true: replace an existing template.',
          },
        },
        required: ['name', 'content'],
      },
    },
    {
      name: 'template_delete',
      description:
        'Delete one template from the library (it moves to the OS recycle bin). Pass ' +
        `"name" like template_read. The daily-note seed \`${dir}/${DAILY_TEMPLATE_FILE}\` ` +
        'is refused: it is app-managed.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The template name, e.g. "meetings/retro".' },
        },
        required: ['name'],
      },
    },
  ];
}

/** Builds the template tool bundle against one port (fresh per ask — the folder is configurable). */
export function createTemplateTools(port: TemplateToolsPort): TemplateTools {
  const dir = normalizeTemplateDir(port.templatesDir());
  const prompts = normalizePromptsDir(dir, port.promptsDir?.());
  const rule = (): VaultWriteMode => port.rule?.() ?? (port.confirm ? 'confirm' : 'auto');
  const specs = buildSpecs(dir).filter(({ again }) => again === true || rule() !== 'off');
  const names = new Set(specs.map((spec) => spec.name));

  const existingPaths = async (): Promise<Set<string>> =>
    new Set(templatePathsInDir(dir, await port.listMarkdownFiles(), prompts));

  const judged = async (path: string, reading: boolean): Promise<string | null> => (await port.judge?.(path, reading)) ?? null;

  /** What the question names as its reason, beside the change. */
  const because = (privateRead: boolean): Pick<TemplateChange, 'reason' | 'foreign'> => {
    const foreign = port.foreign?.() ?? [];
    return { ...(privateRead ? { reason: 'private-read' as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) };
  };

  /** The template's text now, its line ends as `\n`; null: there is none. */
  const textNow = async (path: string): Promise<string | null> =>
    (await existingPaths()).has(path) ? (await (port.current ?? port.read)(path)).replace(/\r\n/g, '\n') : null;

  /** The question may stand for minutes: what was typed or saved meanwhile was not in the text he agreed to replace. */
  const changedSince = async (path: string, before: string | null): Promise<string | null> =>
    (await textNow(path)) === before ? null : `Error: ${path} changed while the user was asked, so nothing was changed. Read it again with template_read, then decide anew.`;

  /** Puts a write to the owner where the group's rule or what the conversation read asks for it; null: it may be written. */
  const refusedWrite = async (change: { readonly path: string; readonly after: string }, signal: AbortSignal | undefined): Promise<string | null> => {
    const reasons = because((await port.asks?.(change.path)) === true);
    const asked = reasons.reason !== undefined || reasons.foreign !== undefined;
    const ask = asked ? (port.confirmDelete ?? port.confirm) : rule() === 'confirm' ? port.confirm : null;
    if (asked && !ask) {
      return reasons.foreign !== undefined ? nobodyToAsk(reasons.foreign) : 'Error: this conversation read a Private folder, and the change cannot be shown to the user here — nothing was written.';
    }
    if (!ask) {
      return null;
    }
    const before = await textNow(change.path);
    const agreed = await raceSignal(ask({ path: change.path, before: before ?? '', after: change.after, ...reasons }, signal), signal);
    return agreed ? changedSince(change.path, before) : 'The user declined the change.';
  };

  const list = async (): Promise<string> => {
    const all = templatePathsInDir(dir, await port.listMarkdownFiles(), prompts);
    const paths: string[] = [];
    for (const path of all) {
      if ((await judged(path, true)) === null) {
        paths.push(path);
      }
    }
    if (paths.length === 0) {
      return `The template library (${dir}/) is empty.`;
    }
    const shown = paths.slice(0, LIST_MAX);
    const lines = [...shown];
    if (paths.length > shown.length) {
      lines.push(`(${paths.length - shown.length} more)`);
    }
    return lines.join('\n');
  };

  const read = async (argsJson: string): Promise<string> => {
    const resolved = resolveTemplate(dir, nameArg(parseArgs(argsJson)), prompts);
    if ('refused' in resolved) {
      return resolved.refused;
    }
    const closedRead = await judged(resolved.path, true);
    if (closedRead !== null) {
      return closedRead;
    }
    if (!(await existingPaths()).has(resolved.path)) {
      return `No template at ${resolved.path}. Call template_list to see the library.`;
    }
    const body = await port.read(resolved.path);
    if (body.length > READ_MAX) {
      return `${body.slice(0, READ_MAX)}\n(truncated at ${READ_MAX} characters)`;
    }
    return body;
  };

  const write = async (argsJson: string, signal: AbortSignal | undefined): Promise<string> => {
    const args = parseArgs(argsJson);
    const content = typeof args['content'] === 'string' ? args['content'] : '';
    if (content.trim() === '') {
      return 'template_write needs a non-empty "content" (the Markdown body).';
    }
    const resolved = resolveTemplate(dir, nameArg(args), prompts);
    if ('refused' in resolved) {
      return resolved.refused;
    }
    const landing = (await port.landingRefusal?.(resolved.path)) ?? null;
    if (landing !== null) {
      return `Error: ${landing}.`;
    }
    const closedWrite = await judged(resolved.path, false);
    if (closedWrite !== null) {
      return closedWrite;
    }
    const overwrite = args['overwrite'] === true;
    const exists = (await existingPaths()).has(resolved.path);
    if (exists && !overwrite) {
      return `A template already exists at ${resolved.path}. Pass "overwrite": true to replace it, or choose another name.`;
    }
    // Every note made of a template would hold what stands in it.
    const allowed = linkedPictures((await textNow(resolved.path)) ?? '', content);
    if ('refused' in allowed) {
      return `Error: nothing was written into ${resolved.path}: ${allowed.refused}`;
    }
    const refused = await refusedWrite({ path: resolved.path, after: allowed.text }, signal);
    if (refused !== null) {
      return refused;
    }
    await port.writeAnnounced(resolved.path, allowed.text);
    const linked = allowed.text === content ? '' : ' A picture of the web was written as a plain link.';
    return exists
      ? `Replaced the template ${resolved.path}.${linked}`
      : `Created the template ${resolved.path}. It is available in the slash menu and the template picker immediately.${linked}`;
  };

  const remove = async (argsJson: string, signal: AbortSignal | undefined): Promise<string> => {
    const resolved = resolveTemplate(dir, nameArg(parseArgs(argsJson)), prompts);
    if ('refused' in resolved) {
      return resolved.refused;
    }
    const landing = (await port.landingRefusal?.(resolved.path)) ?? null;
    if (landing !== null) {
      return `Error: ${landing}.`;
    }
    const closedDelete = await judged(resolved.path, false);
    if (closedDelete !== null) {
      return closedDelete;
    }
    if (resolved.path === `${dir}/${DAILY_TEMPLATE_FILE}`) {
      return `Refusing to delete ${resolved.path} — it seeds new daily notes. Edit it instead.`;
    }
    if (!(await existingPaths()).has(resolved.path)) {
      return `No template at ${resolved.path}.`;
    }
    const askDelete = port.confirmDelete ?? port.confirm;
    if (askDelete) {
      const before = await textNow(resolved.path);
      if (!(await raceSignal(askDelete({ path: resolved.path, before: before ?? '', after: '', ...because(false) }, signal), signal))) {
        return 'The user declined the deletion.';
      }
      const changed = await changedSince(resolved.path, before);
      if (changed !== null) {
        return changed;
      }
    }
    const trashed = await port.remove(resolved.path);
    return trashed
      ? `Deleted the template ${resolved.path} (moved to the recycle bin).`
      : `Deleted the template ${resolved.path} (removed permanently — this volume has no recycle bin).`;
  };

  const run = async (name: string, argsJson: string, signal?: AbortSignal): Promise<string> => {
    try {
      switch (name) {
        case 'template_list':
          return await list();
        case 'template_read':
          return await read(argsJson);
        case 'template_write':
          return rule() === 'off' ? READ_ONLY : await write(argsJson, signal);
        case 'template_delete':
          return rule() === 'off' ? READ_ONLY : await remove(argsJson, signal);
        default:
          return `Unknown tool: ${name}`;
      }
    } catch (err) {
      // A cancellation goes back to the loop as the abort it is.
      if (signal?.aborted === true && err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      return `Error: ${err instanceof Error ? err.message : String(err)}`;
    }
  };

  return { specs, names, run };
}
