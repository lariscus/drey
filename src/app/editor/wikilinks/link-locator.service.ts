import { Injectable, computed, inject } from '@angular/core';
import { linkReach } from '../../../../shared/front-vaults';
import type { VaultFileEntry } from '../../../../shared/ipc-api';
import { noteRelativeLink } from '../../../../shared/note-link';
import { flattenFiles, ignoredFiles } from '../../../../shared/link-rewrite/vault-reading';
import { markdownLinkText } from '../../../../shared/link-scan';
import { encodeLinkPath } from '../../../../shared/vault-link';
import {
  NOTE_FILE,
  buildNoteIndex,
  resolveWikilinkAcrossVaults,
  wikilinkTargetFor,
  type LinkLocation,
  type NoteIndex,
  type VaultNoteIndex,
} from '../../../../shared/wikilinks';
import type { WikilinkCandidate, WikilinkHint } from '@markdown-surface/wikilink';
import { resolveVaultLinkPath } from '@markdown-surface/link-open';
import { I18nService } from '../../i18n';
import { LinkTargetRegistry } from '../../services/link-target-registry.service';
import { SettingsService } from '../../services/settings.service';
import { VaultService } from '../../vault';

/**
 * Where a link leads and how a link to a note is written: the reading half
 * of `WikilinkService`. The index is derived from the vault file trees -- no
 * vault-side index of its own (that is what makes this a base feature,
 * unlike the Tags plugin's vocabulary) -- one per registered vault
 * (ADR-0051), recomputed whenever the tree signals change (open, refresh,
 * own writes, the ADR-0045 watcher push).
 *
 * Resolution is scoped to the linking note's own vault. Link fallback
 * (E13-4): a link that matches nothing there is looked up in the OTHER
 * registered vaults, but only when the link's vault has "Also look for link
 * targets in other vaults" on (`vault.linkFallbackVaults`, off by default);
 * the open project and the notes folder beside it look in each other (ADR-0149).
 * Order: the active vault, then the registry order; the first vault with a
 * match wins, and a name found in several is ambiguous
 * (`LinkLocation.alsoIn`). A document without a vault (a scratch tab like
 * the search summary) looks through all vaults in the same order.
 */
@Injectable({ providedIn: 'root' })
export class LinkLocator {
  private readonly vault = inject(VaultService);
  private readonly settings = inject(SettingsService);
  private readonly claims = inject(LinkTargetRegistry);
  private readonly i18n = inject(I18nService);

  private readonly indexes = computed<Record<string, NoteIndex>>(() =>
    Object.fromEntries(Object.entries(this.vault.trees()).map(([id, tree]) => [id, indexOf(tree)])),
  );

  /** Every vault with its index: the active one first, then the registry order. */
  private readonly ordered = computed<VaultNoteIndex[]>(() => {
    const perVault = this.indexes();
    const active = this.vault.activeVaultId();
    const ids = new Set([...(active === null ? [] : [active]), ...this.vault.vaults().map((v) => v.id), ...Object.keys(perVault)]);
    return [...ids].filter((id) => perVault[id] !== undefined).map((vaultId) => ({ vaultId, index: perVault[vaultId] }));
  });

  private readonly fallbackVaults = computed(() => this.settings.config()?.vault.linkFallbackVaults ?? []);

  /** Another value each time a link may lead somewhere else than before: links on screen are drawn again. */
  readonly revision = computed<object>(() => ({
    ordered: this.ordered(),
    names: this.vault.vaults(),
    fallback: this.fallbackVaults(),
    claims: this.claims.revision(),
  }));

  /** The note or file a wiki link opens, and in which vault; null when no vault it looks in has it. */
  locate(rawTarget: string, fromVaultId: string | null, fromPath: string | null): LinkLocation | null {
    if (fromVaultId === null) {
      return rawTarget.trim() === '' ? null : resolveWikilinkAcrossVaults(rawTarget, '', null, this.ordered(), true);
    }
    const looked = this.searchedVaults(fromVaultId);
    const vaults = this.ordered().filter(({ vaultId }) => looked.includes(vaultId));
    return resolveWikilinkAcrossVaults(rawTarget, fromVaultId, fromPath, vaults, looked.length > 1);
  }

  /** The vaults {@link locate} looks in for a link of a note in `vaultId`. */
  searchedVaults(vaultId: string): readonly string[] {
    return [vaultId, ...linkReach(vaultId, this.vault.vaults(), this.fallbackVaults())];
  }

  /**
   * The link check: null when the link leads nowhere (it is drawn
   * unresolved), else the hover text -- the plugin's own for a target it
   * claims, the vault when the target lives in another one, and a mark on a
   * cross-vault ambiguity.
   */
  inspect(rawTarget: string, fromVaultId: string | null, fromPath: string | null): WikilinkHint | null {
    const location = this.locate(rawTarget, fromVaultId, fromPath);
    if (location === null) {
      const claim = this.claims.claim(rawTarget);
      return claim === null || claim.found === false ? null : { title: claim.title, ambiguous: false };
    }
    if (fromVaultId === null || !location.fallback) {
      return { title: null, ambiguous: false };
    }
    const nameOf = (id: string): string => this.vault.vaults().find((v) => v.id === id)?.name ?? id;
    const vault = nameOf(location.vaultId);
    if (location.alsoIn.length === 0) {
      return { title: this.i18n.t('links.title.other_vault', { vault }), ambiguous: false };
    }
    const others = location.alsoIn.map((id) => `“${nameOf(id)}”`).join(', ');
    return { title: this.i18n.t('links.title.ambiguous', { others, vault }), ambiguous: true };
  }

  /** The vault path a Markdown link opens, in the file's own spelling when the vault has it; null for an address. */
  markdownTarget(href: string, vaultId: string | null, fromPath: string | null): string | null {
    const index = this.indexes()[vaultId ?? this.vault.activeVaultId() ?? ''];
    return resolveVaultLinkPath(fromPath, href, (path) => {
      const key = path.toLowerCase();
      return index?.byPath.get(key) ?? index?.files?.byPath.get(key) ?? null;
    });
  }

  /** The notes the `[[` completion offers in the note `fromPath`, each with the text that opens exactly it. */
  noteNames(vaultId: string | null, fromPath: string | null): WikilinkCandidate[] {
    const vaults = vaultId === null ? this.ordered() : this.ordered().filter((entry) => entry.vaultId === vaultId);
    return vaults.flatMap(({ vaultId: owner, index }) =>
      (index.kept ?? index).all.flatMap((path) => this.candidate(path, owner, index.kept ?? index, vaultId, fromPath) ?? []),
    );
  }

  /** The link to a note of `vaultId` for the note `fromPath`: `[[target]]`, or a Markdown link where none fits. */
  linkTo(path: string, vaultId: string | null, fromPath: string | null): string {
    const target = this.targetFor(path, vaultId, vaultId, fromPath);
    return target === null ? markdownLinkTo(path, fromPath ?? '') : `[[${target}]]`;
  }

  private candidate(
    path: string,
    owner: string,
    index: NoteIndex,
    vaultId: string | null,
    fromPath: string | null,
  ): WikilinkCandidate | null {
    const name = nameOfNote(path);
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const unique = (index.byName.get(name.toLowerCase())?.length ?? 0) === 1;
    const target = this.targetFor(path, owner, vaultId, fromPath, unique);
    if (target !== null) {
      return { name, path, dir, target };
    }
    // A Markdown link is written from the note's own folder: without one there is no way to name this note.
    return vaultId === null || fromPath === null ? null : { name, path, dir, target: path, insert: markdownLinkTo(path, fromPath) };
  }

  private targetFor(
    path: string,
    owner: string | null,
    vaultId: string | null,
    fromPath: string | null,
    unique = this.isUnique(path, owner),
  ): string | null {
    return wikilinkTargetFor(path, unique, (target) => {
      const found = this.locate(target, vaultId, fromPath);
      return found !== null && (owner === null || found.vaultId === owner) ? found.path : null;
    });
  }

  private isUnique(path: string, vaultId: string | null): boolean {
    const index = vaultId === null ? undefined : (this.indexes()[vaultId]?.kept ?? this.indexes()[vaultId]);
    return (index?.byName.get(nameOfNote(path).toLowerCase())?.length ?? 0) === 1;
  }
}

function indexOf(tree: readonly VaultFileEntry[]): NoteIndex {
  const paths = flattenFiles(tree);
  const ignored = ignoredFiles(tree);
  return buildNoteIndex(
    paths.filter((path) => NOTE_FILE.test(path)),
    paths.filter((path) => !NOTE_FILE.test(path)),
    (path) => ignored.has(path),
  );
}

function nameOfNote(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(NOTE_FILE, '');
}

function markdownLinkTo(path: string, fromPath: string): string {
  return markdownLinkText(nameOfNote(path), encodeLinkPath(noteRelativeLink(fromPath, path), false));
}
