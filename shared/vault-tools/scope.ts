/** Which vaults and paths a tool call may touch (ADR-0071), enforced where the tool runs — the prompt only tells. */
import { DEFAULT_CHATS_DIR, isChatNotePath, isDraftPath } from '../structural-folders';
import { deniedPath, deniedText, resolvedTextRefusal } from '../read-deny';
import { foreignFolderOf, foreignLabel, recordsForeign, recordsOwnTabs, withForeignSources } from './foreign';
import { OWN_TABS_SOURCE } from '../web-tab-tools';
import { sourcesForFile } from './source-names';
import { neverReadBy, neverReadRefusal } from './never-read';
import { decideAccess, fromPrivate, gateFolder, hasPrivateRule, linkIntoPrivate, mayReadVault, moveAsks, namesVault, rightOf, writeAsks, type AccessDecision, type VaultAccess } from './access';
import { accessRefusal, climbRefusal, gatedPlace, placeUnreadable, protectedRefusal, readOnlyRefusal } from './access-refusals';
import type { VaultStatus } from '../plugin-api/vault-types';
import { NO_VAULT, type ScopeFile, type ToolVault, type VaultCallOptions } from './types';
import { cleanPath } from './paths';
import { judgeWrite, landingOf, nearestRealPlace } from './write-place';
import { closedRefusal, type ClosedToTools } from './closed';
import { CONVERSATION_RECORD_REFUSAL, isConversationRecord } from './conversation-record';

export { cleanPath, isUnder } from './paths';

export interface ScopedVault { id: string; name: string }

/** The vaults of one call, resolved from its `vault` argument. */
export interface ResolvedVaults {
  vaults: ScopedVault[];
  /** Whether results name their vault: only when more than one is in play. */
  labelled: boolean;
}

export class ToolScope {
  /** The registered vaults this call may touch, in registry order. */
  readonly inScope: readonly ScopedVault[];
  /** The vaults this call may read whose folder is not there now. */
  readonly gone: readonly ScopedVault[];
  /** The files in scope beside those vaults (the attached note), in registered vaults only. */
  readonly files: readonly ScopeFile[];
  private readonly registered: readonly ScopedVault[];
  private readonly activeId: string | null;
  private readonly worked = new Set<string>();
  private privateLetThrough = false;
  private foreignLetThrough: readonly string[] = [];

  constructor(
    private readonly vault: ToolVault,
    private readonly options: VaultCallOptions,
    private readonly closed?: ClosedToTools,
  ) {
    const listed = this.vaults();
    const registered = listed.filter((entry) => entry.exists);
    const allowed = options.scope;
    const reaches = (id: string): boolean => options.filesOnly !== true && (allowed === undefined || allowed.includes(id) || namesVault(options.access, id));
    this.gone = listed.filter((entry) => !entry.exists && reaches(entry.id) && mayReadVault(options.access, entry.id)).map(({ id, name }) => ({ id, name }));
    this.registered = registered.map((entry) => ({ id: entry.id, name: entry.name }));
    // req-817 (decision 4): a vault the right names is in reach by the right; the chip bounds the others.
    this.inScope = this.registered.filter((entry) => reaches(entry.id));
    // A tab outside every vault keeps its name as it is: it is no path.
    this.files = (options.files ?? [])
      .map((file) => (file.vaultId === NO_VAULT ? file : { ...file, path: cleanPath(file.path) }))
      .filter(
        (file) =>
          file.vaultId === NO_VAULT || this.registered.some((entry) => entry.id === file.vaultId),
      );
    this.activeId = options.reach === undefined ? vault.getActiveVaultId() : options.reach.activeVaultId;
  }

  /** The registered vaults, as the request found them when it started. */
  vaults(): readonly VaultStatus[] {
    return this.options.reach?.vaults ?? this.vault.listVaults();
  }

  private listing(): string {
    return this.inScope.map((vault) => `"${vault.id}" (${vault.name})`).join(', ');
  }

  /** What a call without any vault in scope is told. */
  private noVault(): string {
    return this.files.length === 0
      ? 'Error: no vault is available to this call.'
      : `Error: only ${this.files.map((file) => file.path).join(', ')} can be read and changed in this conversation — the rest of the vault is not available.`;
  }

  private notInScope(raw: string): string {
    return this.inScope.length === 0
      ? this.noVault()
      : `Error: vault "${raw}" is not available to this call. Pass one of: ${this.listing()}.`;
  }

  /** The entry of `files` for this vault and path, if it is one of them. */
  file(vaultId: string, path: string): ScopeFile | undefined {
    return this.files.find((file) => file.vaultId === vaultId && file.path === path);
  }

  /**
   * The one vault a single-file tool works in: the `vault` argument, or —
   * without it — the only vault in scope, or the active one when it is
   * in scope. Anything else is a refusal that lists the choices.
   */
  one(raw: unknown): ScopedVault | { error: string } {
    if (typeof raw === 'string' && raw !== '') {
      const named = this.byArgument(raw);
      return named ?? { error: this.notInScope(raw) };
    }
    if (this.inScope.length === 1) {
      return this.inScope[0];
    }
    const active = this.inScope.find((vault) => vault.id === this.activeId);
    if (active !== undefined) {
      return active;
    }
    return {
      error:
        this.inScope.length === 0
          ? this.noVault()
          : `Error: pass the "vault" argument — one of: ${this.listing()}.`,
    };
  }

  /** The vaults a listing or search covers: the named one, or all in scope. */
  many(raw: unknown): ResolvedVaults | { error: string } {
    if (this.inScope.length === 0) {
      return { error: this.noVault() };
    }
    const labelled = this.inScope.length > 1;
    if (typeof raw === 'string' && raw !== '' && raw !== 'all') {
      const named = this.byArgument(raw);
      return named !== undefined ? { vaults: this.working([named]), labelled } : { error: this.notInScope(raw) };
    }
    return { vaults: this.working([...this.inScope]), labelled };
  }

  /**
   * The vault an argument names: its id, or its name as the registry lists it (D-197 — a model names a vault
   * by its name, and the refusal prints the name beside the id). Two vaults of one name in scope: the first
   * in registry order; the id tells them apart.
   */
  private byArgument(raw: string): ScopedVault | undefined {
    return this.inScope.find((vault) => vault.id === raw || vault.name === raw);
  }

  /** A path taken apart from the label of a vault in scope that {@link label} put before it; `vaultId` null: it had none. */
  unlabelled(rawPath: unknown): { readonly vaultId: string | null; readonly path: string } {
    const path = cleanPath(rawPath);
    const colon = path.indexOf(':');
    const prefix = path.slice(0, Math.max(0, colon));
    const known = prefix !== '' && (this.inScope.some((vault) => vault.id === prefix) || this.files.some((file) => file.vaultId === prefix));
    return known ? { vaultId: prefix, path: cleanPath(path.slice(colon + 1)) } : { vaultId: null, path };
  }

  /**
   * The vault and path of a single-file call. Results print a file as
   * `vaultId:path` when several vaults are in play, and a model copies
   * that into `path` — so such a label is taken apart here instead of
   * being looked up as a file name.
   */
  locate(rawPath: unknown, rawVault: unknown): { vault: ScopedVault; path: string } | { error: string } {
    const { vaultId: prefix, path } = this.unlabelled(rawPath);
    const vaultArg = prefix !== null && (typeof rawVault !== 'string' || rawVault === '') ? prefix : rawVault;
    if (path === '') {
      return { error: 'Error: "path" is empty — pass a vault-relative path such as notes/topic.md.' };
    }
    // A file that is in scope by itself (the attached note) is found by
    // its path alone, whichever vaults the scope names.
    const named = typeof vaultArg === 'string' && vaultArg !== '' ? vaultArg : null;
    const own = this.files.find(
      (file) => cleanPath(file.path) === path && (named === null || file.vaultId === named),
    );
    if (own !== undefined) {
      if (own.vaultId === NO_VAULT) {
        return { vault: { id: NO_VAULT, name: 'the editor' }, path: own.path };
      }
      const home = this.registered.find((entry) => entry.id === own.vaultId);
      if (home !== undefined) {
        return { vault: this.working([home])[0]!, path };
      }
    }
    const vault = this.one(vaultArg);
    return 'error' in vault ? vault : { vault: this.working([vault])[0]!, path };
  }

  private working(vaults: ScopedVault[]): ScopedVault[] {
    vaults.forEach(({ id }) => this.worked.add(id));
    return vaults;
  }

  /** The one vault this call worked in; null: several, or none. */
  get workedIn(): string | null {
    const [only] = this.worked;
    return this.worked.size === 1 ? only! : null;
  }

  /** The rights this call carries. */
  get access(): VaultAccess | undefined {
    return this.options.access;
  }

  /** Whether the call may read anything of `vaultId` (`mayReadVault`). */
  mayReadVault(vaultId: string): boolean {
    return mayReadVault(this.options.access, vaultId);
  }

  /** `vaultId:path` where several vaults are in play, the bare path otherwise. */
  label(vault: ScopedVault, path: string, labelled: boolean): string {
    return labelled ? `${vault.id}:${path}` : path;
  }

  /** Whether the call may look at pictures: then they are listed and no binary files to it. */
  get looks(): boolean {
    return this.options.look !== undefined;
  }

  /** req-540: whether `path` is on the read deny list of a call that carries it (by name alone — listings). */
  isDenied(path: string, vaultId?: string): boolean {
    return (this.options.denyList === true && deniedText(path, this.looks) !== null) || this.neverReadRefusal(path, vaultId) !== null;
  }

  /** Whether the file `path` may not travel with a folder the call moves: a secret, a *Never read* file, one of the app's own. */
  staysPut(path: string, vaultId: string): boolean {
    const secret = this.options.denyList === true && deniedPath(path)?.reason === 'secret';
    return secret || this.neverReadRefusal(path, vaultId) !== null || this.isProtected(path, vaultId) || this.isReadOnly(path);
  }

  /** D-321: the refusal of `path` by the *Never read* lists this call's access carries for its vault; null when none denies it. */
  private neverReadRefusal(path: string, vaultId: string | undefined): string | null {
    return vaultId !== undefined && neverReadBy(this.options.access, vaultId, path) ? neverReadRefusal(path) : null;
  }

  private hasNeverRead(vaultId: string): boolean {
    return (this.options.access?.neverRead?.[vaultId] ?? []).length > 0;
  }

  /**
   * The refusal of reading `path` in `vaultId`, judged by its name and then by where it really lies: the *Never read*
   * lists, req-540's deny list for a call that carries it, a conversation's record, the read point. A file that is not
   * there is judged like one that is, so the answer does not tell what a closed folder holds. Null: it may be read.
   * `shown`: what is read reaches the model (a search that only matches passes false; its hits are disclosed one by one).
   */
  async readRefusal(vaultId: string, path: string, shown = true, looks = this.looks): Promise<string | null> {
    const refusal = vaultId === NO_VAULT ? null : ((await this.nameRefusal(vaultId, path, looks)) ?? (await this.placeRefusal(vaultId, path, looks)));
    if (refusal === null && shown) {
      await this.noteRead(vaultId, path);
    }
    return refusal;
  }

  /** {@link readRefusal} of a picture that is copied into a new file: no model sees it, so it does not matter whether this one looks at pictures. */
  copyRefusal(vaultId: string, path: string): Promise<string | null> {
    return this.readRefusal(vaultId, path, true, true);
  }

  /** The refusal of a read by the path as it is named. */
  private async nameRefusal(vaultId: string, path: string, looks: boolean): Promise<string | null> {
    const denied = this.options.denyList === true ? (deniedText(path, looks)?.message ?? null) : null;
    return this.neverReadRefusal(path, vaultId) ?? denied ?? (await this.recordRefusal(vaultId, path)) ?? this.gateRefusal(vaultId, path);
  }

  /** The refusal of a read by where the path really lies, every link followed. */
  private async placeRefusal(vaultId: string, path: string, looks: boolean): Promise<string | null> {
    const gated = this.options.denyList === true || rightOf(this.options.access, vaultId) !== undefined;
    if (!gated && !this.closesRecords() && !this.hasNeverRead(vaultId)) {
      return null;
    }
    const real = await this.realOf(vaultId, path);
    if (real === undefined) {
      return placeUnreadable(path);
    }
    if (real === null) {
      return gated ? (resolvedTextRefusal(path, null, looks)?.message ?? null) : null;
    }
    if (real.toLowerCase() === cleanPath(path).toLowerCase()) {
      return null;
    }
    const denied = this.options.denyList === true ? (resolvedTextRefusal(path, real, looks)?.message ?? null) : null;
    return this.neverReadRefusal(real, vaultId) ?? denied ?? (await this.recordRefusal(vaultId, real)) ?? this.refusalFor(vaultId, real);
  }

  /** The refusal of a conversation's record: as a whole, or by the judgement of the one chat where the call may look into chats. */
  private async recordRefusal(vaultId: string, path: string): Promise<string | null> {
    return this.options.access?.readsPrivate !== true && (await this.isPrivateRecord(vaultId, path)) ? CONVERSATION_RECORD_REFUSAL : null;
  }

  /** Whether `path` is a record that counts as *Private*: a chat that read some, and any other while a rule is *Private*, unless its chat is judged `open`. */
  private async isPrivateRecord(vaultId: string, path: string): Promise<boolean> {
    if (!isConversationRecord(cleanPath(path), this.chatsDirOf(vaultId))) {
      return false;
    }
    const state = this.isChat(vaultId, path) ? await this.options.chats!(vaultId, cleanPath(path)) : 'unknown';
    return state === 'private' || (state !== 'open' && hasPrivateRule(this.options.access));
  }

  /** Whether `path` is a chat this call may look into, once it is judged. */
  isChat(vaultId: string, path: string): boolean {
    return this.options.chats !== undefined && vaultId === this.activeId && this.liesAmongChats(vaultId, path);
  }

  /** Whether `path` is a chat by where it lies, also in a vault whose chats this call does not look into. */
  liesAmongChats(vaultId: string, path: string): boolean {
    return isChatNotePath(cleanPath(path), this.chatsDirOf(vaultId));
  }

  /** The vault whose chats this call may look into; null: none. */
  get chatsVault(): ScopedVault | null {
    return this.options.chats === undefined ? null : (this.inScope.find(({ id }) => id === this.activeId) ?? null);
  }

  /**
   * Where `path` really lies, a part that is not there yet as named; null: outside the vault; undefined: it cannot be
   * told (a link that leads nowhere, a folder the disk does not resolve).
   */
  private async realOf(vaultId: string, path: string): Promise<string | null | undefined> {
    const named = cleanPath(path);
    const place = await nearestRealPlace(named, (rel) => this.vault.realPath(rel, vaultId), { present: (rel) => this.vault.entryExists(rel, vaultId) });
    switch (place.kind) {
      case 'at':
        return place.path;
      case 'none':
        return named;
      case 'outside':
        return null;
      case 'failed':
        return undefined;
    }
  }

  /**
   * Rule 1 at the read point: a read let through that came from a *Private* folder — by its name, where a link of it
   * really leads (a place that cannot be told counts), or a conversation's own record while a rule is *Private* — binds the call's conversation
   * ({@link readPrivate}).
   */
  async noteRead(vaultId: string, path: string): Promise<void> {
    await this.noteForeign(vaultId, path);
    if (this.privateLetThrough || vaultId === NO_VAULT) {
      return;
    }
    if (await this.isPrivateRecord(vaultId, path)) {
      this.privateLetThrough = true;
      return;
    }
    if (!hasPrivateRule(this.options.access)) {
      return;
    }
    if (fromPrivate(this.options.access, vaultId, path)) {
      this.privateLetThrough = true;
      return;
    }
    const real = await this.realOf(vaultId, path);
    this.privateLetThrough = real === undefined || fromPrivate(this.options.access, vaultId, real ?? path) || (await this.isPrivateRecord(vaultId, real ?? path));
  }

  /**
   * A read let through that came from a folder with text from others, by its name or where it really lies (a place that
   * cannot be told: by its name alone), or of the record of a conversation that read some itself.
   */
  private async noteForeign(vaultId: string, path: string): Promise<void> {
    if (vaultId === NO_VAULT) {
      return;
    }
    const record = isConversationRecord(cleanPath(path), this.chatsDirOf(vaultId)) ? await this.vault.readFile(path, vaultId).then(({ content }) => content, () => null) : '';
    // A record that cannot be read just now counts as one that read his own tabs (as `judgeRead` has it).
    if (record === null || recordsForeign(record)) {
      this.foreignLetThrough = withForeignSources(this.foreignLetThrough, [foreignLabel(this.nameOf(vaultId), cleanPath(path)), ...(record === null || recordsOwnTabs(record) ? [OWN_TABS_SOURCE] : [])]);
    }
    if (this.options.access?.foreign === undefined || this.addForeign(vaultId, path)) {
      return;
    }
    this.addForeign(vaultId, (await this.realOf(vaultId, path)) ?? path);
  }

  private addForeign(vaultId: string, path: string): boolean {
    const folder = foreignFolderOf(this.options.access, vaultId, path);
    if (folder !== null) {
      this.foreignLetThrough = withForeignSources(this.foreignLetThrough, [foreignLabel(this.nameOf(vaultId), folder)]);
    }
    return folder !== null;
  }

  /** The folders with text from others this call let something of through, as the owner reads their names. */
  get readForeign(): readonly string[] {
    return this.foreignLetThrough;
  }

  /**
   * What the conversation read from others before this call (its caller says so): what a change is asked for then (ADR-0152, ADR-0225).
   * What the call itself reads does not count, for no model has seen it yet.
   */
  get foreignSources(): readonly string[] {
    return this.options.foreign?.() ?? [];
  }

  /** {@link foreignSources} as a file may name them: no name of a *Private* folder. */
  get sourcesForFile(): readonly string[] {
    return sourcesForFile(this.foreignSources, this.options.access, this.vaults());
  }

  private isPrivatePlace(vaultId: string, path: string): boolean {
    return fromPrivate(this.options.access, vaultId, path) || isConversationRecord(cleanPath(path), this.chatsDirOf(vaultId));
  }

  /** Whether this call let through anything of a *Private* folder — what binds its conversation to readers with the flag. */
  get readPrivate(): boolean {
    return this.privateLetThrough;
  }

  /** ADR-0141 rule 3: the conversation read *Private* (its caller says so) or this call let *Private* through. */
  get bound(): boolean {
    return this.options.bound?.() === true || this.privateLetThrough;
  }

  /**
   * Whether `path` is a conversation's own record (a chat note, a session file of Pia's) closed to this call's reader:
   * while a rule is *Private*, a record may hold what such a folder said, so it reads as *Private* — closed to a reader
   * without the flag. No folder rule reopens it.
   */
  isClosedRecord(path: string, vaultId: string): boolean {
    return vaultId !== NO_VAULT && this.closesRecords() && isConversationRecord(cleanPath(path), this.chatsDirOf(vaultId));
  }

  private closesRecords(): boolean {
    return hasPrivateRule(this.options.access) && this.options.access?.readsPrivate !== true;
  }

  /** The read point's decision for `path` in `vaultId` by its name; null = not gated (no right for the vault). */
  accessOf(vaultId: string, path: string): AccessDecision | null {
    return vaultId === NO_VAULT ? null : decideAccess(this.options.access, vaultId, path);
  }

  /** Whether a listing or a search may show `path` — open, or in a vault without a right. */
  isReleased(vaultId: string, path: string): boolean {
    const decision = this.accessOf(vaultId, path);
    return decision === null || decision === 'open';
  }

  /** A file a result showed (a listing, a search, the task list): one of a *Private* folder binds the call. */
  disclose(vaultId: string, path: string): void {
    if (vaultId !== NO_VAULT) {
      this.addForeign(vaultId, path); // a name is text of whoever wrote it
    }
    if (!this.privateLetThrough && vaultId !== NO_VAULT && hasPrivateRule(this.options.access) && this.isPrivatePlace(vaultId, path)) {
      this.privateLetThrough = true;
    }
  }

  /** The same for a file whose text a result shows (a search's lines): also judged where a link of it leads. */
  async discloseText(vaultId: string, path: string): Promise<void> {
    this.disclose(vaultId, path);
    await this.noteForeign(vaultId, path);
  }

  /**
   * L5: whether a listing holds `path` back for where it really lies (`real`, its link followed) — in a folder the
   * gate does not release, or in a *Local only* one under a name that is not; null: a link out of the vault.
   * Null when no right gates the vault: nothing is judged (`link-hold.ts`).
   */
  linkJudge(vaultId: string): ((path: string, real: string | null) => boolean) | null {
    if (rightOf(this.options.access, vaultId) === undefined) {
      return null;
    }
    return (path, real) => real === null || this.isDenied(real, vaultId) || !this.isReleased(vaultId, real) || linkIntoPrivate(this.options.access, vaultId, path, real);
  }

  /** req-817: the folder a listing names for a gated `path`, labelled like a path ('' = the top level). */
  gatedFolder(vaultId: string, path: string): string {
    return gateFolder(this.options.access, vaultId, path);
  }

  /**
   * req-817: the gate's refusal of `path` in `vaultId` by its name: a path that climbs with `..`, a path whose folder
   * is not released. Null: the gate lets the name through. A refusal names the folder and the next step, never content.
   */
  private gateRefusal(vaultId: string, path: string): string | null {
    if (rightOf(this.options.access, vaultId) === undefined) {
      return null;
    }
    return cleanPath(path).split('/').includes('..') ? climbRefusal(path) : this.refusalFor(vaultId, path);
  }

  /**
   * D-274: the refusal of changing `path` in `vaultId` where it would really land (`write-place.ts`), the app's own
   * folders and files behind a link included, then what a plugin closes to tools (`closed.ts`); null: it may.
   */
  async writeRefusal(vaultId: string, path: string): Promise<string | null> {
    const gate = (real: string): string | null =>
      this.refusalFor(vaultId, real) ?? (this.isProtected(real, vaultId) ? protectedRefusal(path) : this.isReadOnly(real) ? readOnlyRefusal(path) : null);
    const neverRead = (at: string): string | null => this.neverReadRefusal(at, vaultId);
    const judge = { vaultId, path, denyList: this.options.denyList === true, gate, neverRead };
    return (await judgeWrite(this.vault, judge, () => this.gateRefusal(vaultId, path))) ?? (await this.closedRefusal(vaultId, path));
  }

  /** The refusal of a plugin that closes `path` to tools; null: none does. */
  async closedRefusal(vaultId: string, path: string): Promise<string | null> {
    // The vaults of the request, not of this moment: a switch of the project opens none of its closed documents.
    const vault = { listVaults: () => [...this.vaults()], realPath: (rel: string, id: string) => this.vault.realPath(rel, id), entryExists: (rel: string, id: string) => this.vault.entryExists(rel, id) };
    return this.closed === undefined ? null : closedRefusal(vault, this.closed, vaultId, path);
  }

  /**
   * ADR-0141 rule 3: a change where it really lands, outside *Private*, of a conversation (or call) that read it is
   * asked — and one whose landing cannot be told (a hard link, `landingOf` rejects).
   */
  async writeAsks(vaultId: string, path: string): Promise<boolean> {
    if (!this.bound) {
      return false;
    }
    const landing = await landingOf(this.vault, vaultId, path).catch(() => null);
    return landing === null || writeAsks(this.options.access, vaultId, landing, true);
  }

  /**
   * A move is asked in a bound conversation (rule 3), and out of *Private* always ("Immer nachfragen"), as they land;
   * a source or target whose landing cannot be told (a hard link) counts as possibly *Private*: asked.
   */
  async moveAsks(vaultId: string, from: string, to: string, toVaultId = vaultId): Promise<boolean> {
    if (this.bound) {
      return true;
    }
    const land = (path: string, vault: string): Promise<string | null> => landingOf(this.vault, vault, path).catch(() => null);
    const [source, target] = [await land(from, vaultId), await land(to, toVaultId)];
    return source === null || target === null || moveAsks(this.options.access, vaultId, source, target, toVaultId);
  }

  /** The registry's name of `vaultId` — what a refusal names. */
  nameOf(vaultId: string): string {
    return this.registered.find((entry) => entry.id === vaultId)?.name ?? vaultId;
  }

  private refusalFor(vaultId: string, path: string): string | null {
    const decision = this.accessOf(vaultId, path);
    if (decision === null || decision === 'open') {
      return null;
    }
    return accessRefusal(decision, gatedPlace(this.nameOf(vaultId), this.gatedFolder(vaultId, path)));
  }

  /** Whether `path` in `vaultId` is one of the app's own folders (its chats folder, `.drafts/`) this call must leave alone. */
  isProtected(path: string, vaultId: string): boolean {
    if (this.isClosedRecord(path, vaultId)) {
      return true;
    }
    return this.options.protectAppFolders === true && (isChatNotePath(path, this.chatsDirOf(vaultId)) || isDraftPath(path));
  }

  /** The vault's chats folder (req-599), `chats` when the vault does not name one. */
  private chatsDirOf(vaultId: string): string {
    return this.vaults().find((v) => v.id === vaultId)?.chatsDir ?? DEFAULT_CHATS_DIR;
  }

  /** req-581: whether `path` is one of the call's read-only paths (a file that changes only through its owner's confirmation). */
  isReadOnly(path: string): boolean {
    return this.options.readOnlyPaths?.includes(cleanPath(path)) === true;
  }
}
