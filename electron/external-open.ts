import { isUtf8 } from 'node:buffer';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import type { ExternalFileContent, ExternalSaveRequest, ExternalSaveResult, OpenRequest } from '../shared/ipc-api';
import type { DocumentRouteSaveResult } from '../shared/plugin-api';
import { i18n } from '../shared/i18n';
import type { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import { saveGuarded, type ExternalFileHistory } from './external-save';
import { isExternalOpenPath } from '../shared/external-open';
import { readClaimedText, type ClaimedReadFs } from './claimed-read';
import { canonical, locateInVaults, type VaultRoot } from './external-open-paths';

export { extractOpenPaths, locateInVaults, type VaultRoot } from './external-open-paths';

/** Larger files are refused -- an external tab is a viewer, not a hex editor. */
export const MAX_EXTERNAL_FILE_BYTES = 50 * 1024 * 1024;

/**
 * What the gate needs of the base's document routes (SDK 1.121, req-725): a plugin
 * that claims an out-of-vault file (the tickets plugin's dricket checkout) serves its
 * save and names its tab. `DocumentRoutes` satisfies it.
 */
export interface ExternalFileRoutes {
  fileRouteFor(absolutePath: string): {
    readonly route: { saveFile?(request: { path: string; body: string; force: boolean }): Promise<DocumentRouteSaveResult> };
    readonly label: string;
  } | null;
  fileTitleOf(absolutePath: string, content: string): string | null;
  /** SDK 1.179: a route claims the file and marks it read-only; a route that throws marks nothing. */
  readOnlyFileOf(absolutePath: string): boolean;
  /** SDK 1.179: the real folder that claim is held to, or null. */
  readOnlyRootOf(absolutePath: string): string | null;
}

const toLf = (text: string): string => text.replace(/\r\n/g, '\n');

/** Case-insensitive on win32, exact elsewhere -- the identity of a file in the allowlist and in the local history. */
export function allowKey(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Where files the OS hands to Drey wait, and the only door through which the
 * renderer can read an out-of-vault file (ADR-0054).
 *
 * Launch argv / `second-instance` paths arrive via {@link enqueue}. Until the
 * renderer has pulled once ({@link takePending}) they queue -- a push at
 * cold start would fire before its listener exists, and classification needs
 * the vault registry, which only exists after startup. After the first pull
 * the gate is `ready` and every later `enqueue` classifies and pushes
 * straight away through `send`.
 *
 * Classification puts a path inside a registered vault as an ordinary vault
 * open; anything else becomes an `external` request and joins the read
 * allowlist. The allowlist is what keeps `read` from being an arbitrary file
 * read: the renderer can only ever read a path main itself collected from the
 * OS, with a registered extension, under the size cap -- or one a plugin's
 * document route claims now (SDK 1.121) -- whatever its extension since SDK 1.179
 * when the route marks it read-only, then only through `readClaimedText`
 * (`claimed-read.ts`): text, off the read deny list, at most 5 MB.
 */
export class ExternalFileGate {
  private queued: string[] = [];
  private ready = false;
  private readonly allowed = new Set<string>();
  /** The read-only claimed files served this session (SDK 1.179), by `allowKey`. */
  private readonly served = new Set<string>();
  private routes: ExternalFileRoutes | null = null;
  private history: ExternalFileHistory | null = null;
  private locks: NoteLocks | null = null;
  private otherVaults: () => readonly VaultRoot[] = () => [];

  constructor(
    private readonly getVaults: () => readonly VaultRoot[],
    private readonly send: (requests: OpenRequest[]) => void,
    private readonly maxBytes: number = MAX_EXTERNAL_FILE_BYTES,
    private readonly claimedFs?: ClaimedReadFs,
  ) {}

  /** The document routes, once the services exist (the gate is built before them). */
  useDocumentRoutes(routes: ExternalFileRoutes): void {
    this.routes = routes;
  }

  /** The local note history: an overwrite keeps the text it replaces (ADR-0060, req-725). */
  useHistory(history: ExternalFileHistory): void {
    this.history = history;
  }

  /** The save lock every other writer of a note takes (ADR-0060). */
  useLocks(locks: NoteLocks): void {
    this.locks = locks;
  }

  /** The folders of the workspaces that are not open: a file in one opens as an outside file, yet a Read only one stays so. */
  useOtherVaults(list: () => readonly VaultRoot[]): void {
    this.otherVaults = list;
  }

  /** Files from a launch: queued before the renderer is ready, pushed after. */
  enqueue(absolutePaths: readonly string[]): void {
    if (absolutePaths.length === 0) {
      return;
    }
    if (this.ready) {
      this.send(this.classifyAll(absolutePaths));
    } else {
      this.queued.push(...absolutePaths);
    }
  }

  /** The renderer's cold-start pull: drains the queue and marks it ready. */
  takePending(): OpenRequest[] {
    this.ready = true;
    const pending = this.classifyAll(this.queued);
    this.queued = [];
    return pending;
  }

  /** Whether a tab of this file may come back in the next run with its unsaved text: main reads it now. */
  mayKeep(absolutePath: string): boolean {
    const key = allowKey(absolutePath);
    return isExternalOpenPath(absolutePath) && this.allowed.has(key);
  }

  /** Whether main serves the file to the window in this run: admitted, or claimed by a plugin's document route. */
  serves(absolutePath: string): boolean {
    return this.mayKeep(absolutePath) || this.routeOf(absolutePath) !== null;
  }

  /** A file main itself noted beside a tab's unsaved text ({@link mayKeep}): readable and writable again in this run. */
  admitKept(absolutePath: string): void {
    if (isExternalOpenPath(absolutePath)) {
      this.allowed.add(allowKey(absolutePath));
    }
  }

  /**
   * The route that owns the file, when one does (req-725). A file of another kind than the OS hands Drey counts
   * only when its route also marks it read-only (SDK 1.179); the base shows it read-only and refuses its save.
   */
  private routeOf(absolutePath: string): ReturnType<ExternalFileRoutes['fileRouteFor']> {
    const owner = this.routes?.fileRouteFor(path.resolve(absolutePath)) ?? null;
    return owner === null || isExternalOpenPath(absolutePath) || this.readOnly(absolutePath) ? owner : null;
  }

  /**
   * SDK 1.179: whether this gate served the file read-only during this session -- a tab may still hold its text after
   * the claim ended, so a turn's note or selection is refused on this, not on the live claim alone (fail-closed).
   */
  servedReadOnly(absolutePath: string): boolean {
    return this.served.has(allowKey(absolutePath));
  }

  /** Whether a route claims the file and marks it read-only (SDK 1.179). */
  private readOnly(absolutePath: string): boolean {
    return this.routes?.readOnlyFileOf(path.resolve(absolutePath)) === true;
  }

  /**
   * Throws unless `absolutePath` is a path main collected itself: from the OS,
   * or -- to read -- one a plugin's document route claims.
   */
  private assertAllowed(absolutePath: string, verb: 'read' | 'written'): void {
    if (verb === 'read' && this.routeOf(absolutePath) !== null) {
      return;
    }
    if (!this.allowed.has(allowKey(absolutePath)) || !isExternalOpenPath(absolutePath)) {
      throw new Error(`This file was not opened from the operating system and cannot be ${verb}.`);
    }
  }

  /**
   * The gate never writes into a registered vault -- the vault manager owns that IO
   * and its guards. A folder the workspace marks Read only (req-703, a `reference`
   * vault) says so; any other vault says where the file is saved instead. Of the
   * workspaces that are not open only the Read only folders refuse.
   */
  private assertOutsideVaults(absolutePath: string): void {
    const holderIn = (vaults: readonly VaultRoot[]): VaultRoot | undefined => {
      const located = locateInVaults(vaults, absolutePath);
      return located === null ? undefined : vaults.find((v) => v.id === located.vaultId);
    };
    const other = holderIn(this.otherVaults());
    const vault = holderIn(this.getVaults()) ?? (other?.kind === 'reference' ? other : undefined);
    if (vault === undefined) {
      return;
    }
    const name = vault.name ?? path.basename(vault.path);
    throw new Error(i18n.t(vault.kind === 'reference' ? 'external.save.read_only' : 'external.save.in_vault', { name }));
  }

  /** Reads an allowlisted external file; rejects everything else. A read-only claimed one: `readClaimedText`. */
  async read(absolutePath: string): Promise<ExternalFileContent> {
    if (this.readOnly(absolutePath)) {
      const claimed = (real: string): { root: string | null } | null =>
        this.routes?.fileRouteFor(real) != null && this.readOnly(real) ? { root: this.routes.readOnlyRootOf(real) } : null;
      const file = await readClaimedText(absolutePath, claimed, this.maxBytes, this.claimedFs);
      this.served.add(allowKey(absolutePath));
      this.served.add(allowKey(file.real));
      const title = this.routes?.fileTitleOf(file.real, file.content) ?? null;
      return { content: file.content, modifiedMs: file.modifiedMs, ...(title === null ? {} : { title }), routed: true, readOnly: true };
    }
    this.assertAllowed(absolutePath, 'read');
    const stat = await fsp.stat(absolutePath);
    if (!stat.isFile()) {
      throw new Error('Not a file.');
    }
    if (stat.size > this.maxBytes) {
      throw new Error(i18n.t('external.read.too_large', { mb: Math.round(this.maxBytes / (1024 * 1024)) }));
    }
    const bytes = await fsp.readFile(absolutePath);
    const content = bytes.toString('utf-8');
    const title = this.routes?.fileTitleOf(path.resolve(absolutePath), content) ?? null;
    const routed = this.routeOf(absolutePath) !== null;
    return { content, modifiedMs: stat.mtimeMs, ...(title === null ? {} : { title }), ...(routed ? { routed: true as const } : {}), ...(isUtf8(bytes) ? {} : { otherEncoding: true as const }) };
  }

  /**
   * The editor's save of an out-of-vault tab (req-725). A file a plugin's document
   * route owns goes to the route -- it is written by no other path. Anything else
   * must be a path main admitted itself (from the OS),
   * outside every registered vault, and is saved guarded (`saveGuarded`, ADR-0060).
   */
  async save(request: ExternalSaveRequest): Promise<ExternalSaveResult> {
    if (this.readOnly(request.path)) {
      // SDK 1.179: main refuses it itself, whatever the route's save would do.
      throw new Error(i18n.t('external.save.read_only_file'));
    }
    const owner = this.routeOf(request.path);
    if (owner !== null && owner.route.saveFile !== undefined) {
      const outcome = await owner.route.saveFile({ path: path.resolve(request.path), body: toLf(request.body), force: request.force === true });
      if ('conflict' in outcome) {
        return { content: request.body, modifiedMs: request.baseModifiedMs ?? 0, conflict: outcome.conflict };
      }
      return { content: outcome.content, modifiedMs: outcome.modifiedMs };
    }
    this.assertAllowed(request.path, 'written');
    this.assertOutsideVaults(request.path);
    return saveGuarded(request, { maxBytes: this.maxBytes, history: this.history, historyKey: allowKey(request.path), locks: this.locks });
  }

  private classifyAll(absolutePaths: readonly string[]): OpenRequest[] {
    const vaults = this.getVaults();
    const seen = new Set<string>();
    const out: OpenRequest[] = [];
    for (const absolute of absolutePaths) {
      const located = locateInVaults(vaults, absolute);
      const request: OpenRequest =
        located !== null
          ? { kind: 'vault', vaultId: located.vaultId, path: located.path }
          : { kind: 'external', path: canonical(absolute) };
      const identity =
        request.kind === 'vault' ? `${request.vaultId}::${request.path}` : allowKey(request.path);
      if (seen.has(identity)) {
        continue;
      }
      seen.add(identity);
      if (request.kind === 'external') {
        this.allowed.add(allowKey(request.path));
      }
      out.push(request);
    }
    return out;
  }
}
