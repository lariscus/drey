/**
 * Which errands stand in the open notes and what may be started now (ADR-0176). It finds and tells; only a press starts
 * one (`errand-runner.ts`). Pure of the SDK: documents and settings come in as ports.
 */
import type { Tree } from '@lezer/common';
import { errandsIn, type FoundErrand } from '../../../../shared/errands/find';
import { atPlace, placesOf, type ErrandPlace } from '../../../../shared/errands/place';

/** An open tab as the errands need it. */
export interface ErrandDoc {
  readonly vaultId: string | null;
  readonly path: string;
  readonly kind: string;
  readonly buffer: string;
  readonly readOnly?: boolean;
}

/** Why an errand cannot be started now, as a catalog key; null: it can. */
export type Reason = 'assistant.errand.off' | 'assistant.errand.unsaved' | 'assistant.errand.running' | null;

export interface OpenErrandsPorts {
  documents(): readonly ErrandDoc[];
  llmEnabled(): boolean;
  /** The text as the host's editor reads it. */
  treeOf(text: string): Tree;
  /** Drey's own notes (chats, drafts): what stands there is no note of his. */
  ownNote(path: string): boolean;
}

/** From this length on, searching a note takes long enough to be felt while he types, and waits for a pause. */
export const LONG_NOTE = 30_000;
export const PAUSE_MS = 250;
/** Notes whose errands are kept, so what did not change is not searched again. */
const KEPT = 24;

export class OpenErrands {
  /** The names an errand can call; empty until the settings were read. */
  names: readonly string[] = [];
  private readonly running = new Set<string>();
  private kept: { readonly names: readonly string[]; readonly found: Map<string, readonly FoundErrand[]> } = { names: [], found: new Map() };

  constructor(private readonly ports: OpenErrandsPorts) {}

  /** The tab of a surface: its own vault's, else the one of that path in no vault. Null: errands do not stand there. */
  docAt(path: string | null, vaultId: string | null): ErrandDoc | null {
    const tabs = this.ports.documents().filter((doc) => doc.path === path && doc.kind === 'text');
    const doc = tabs.find((one) => one.vaultId === vaultId) ?? tabs.find((one) => one.vaultId === null);
    return doc === undefined || !this.holds(doc) ? null : doc;
  }

  /** The open notes errands can stand in. */
  notes(): readonly ErrandDoc[] {
    return this.ports.documents().filter((doc) => doc.kind === 'text' && this.holds(doc));
  }

  in(text: string): readonly FoundErrand[] {
    if (this.names.length === 0) {
      return [];
    }
    if (this.kept.names !== this.names) {
      this.kept = { names: this.names, found: new Map() };
    }
    const { found } = this.kept;
    const errands = found.get(text) ?? errandsIn(text, this.names, (body) => this.ports.treeOf(body));
    found.delete(text);
    found.set(text, errands);
    if (found.size > KEPT) {
      found.delete(found.keys().next().value!);
    }
    return errands;
  }

  /** The errands of the note a place names, as it reads now. */
  beside(place: ErrandPlace): readonly FoundErrand[] {
    const doc = this.docAt(place.path, place.vaultId);
    return doc === null || doc.vaultId !== place.vaultId ? [] : this.in(doc.buffer);
  }

  /** The errand of a place as the note reads now; null when its line changed. */
  now(place: ErrandPlace): FoundErrand | null {
    return atPlace(this.beside(place), place);
  }

  /** Why each of a note's errands cannot be started now. */
  reasons({ vaultId, path }: Pick<ErrandDoc, 'vaultId' | 'path'>, found: readonly FoundErrand[]): readonly Reason[] {
    if (vaultId === null) {
      return found.map(() => 'assistant.errand.unsaved');
    }
    const other = this.ports.llmEnabled() ? null : 'assistant.errand.off';
    return placesOf({ vaultId, path }, found).map((place) => (this.isRunning(place) ? 'assistant.errand.running' : other));
  }

  setRunning(place: ErrandPlace, on: boolean): void {
    if (on) {
      this.running.add(keyOf(place));
    } else {
      this.running.delete(keyOf(place));
    }
  }

  isRunning(place: ErrandPlace): boolean {
    return this.running.has(keyOf(place));
  }

  private holds(doc: ErrandDoc): boolean {
    return doc.readOnly !== true && /\.(?:md|markdown)$/i.test(doc.path) && !this.ports.ownNote(doc.path);
  }
}

const keyOf = ({ vaultId, path, line, at, nth }: ErrandPlace): string => JSON.stringify([vaultId, path, line, at, nth]);
