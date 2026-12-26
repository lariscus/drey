/**
 * Which errands stand in the open notes and what may be started now (ADR-0176). It finds and tells; only a press starts
 * one (`errand-runner.ts`). Pure of the SDK: documents and settings come in as ports.
 */
import type { Tree } from '@lezer/common';
import { errandsIn, type FoundErrand } from '../../../../shared/errands/find';
import { atPlace, placeOf, type ErrandPlace } from '../../../../shared/errands/place';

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

export class OpenErrands {
  /** The names an errand can call; empty until the settings were read. */
  names: readonly string[] = [];
  private readonly running = new Set<string>();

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
    return this.names.length === 0 ? [] : errandsIn(text, this.names, (body) => this.ports.treeOf(body));
  }

  /** The errand of a place as the note reads now; null when its line changed. */
  now(place: ErrandPlace): FoundErrand | null {
    const doc = this.docAt(place.path, place.vaultId);
    return doc === null || doc.vaultId !== place.vaultId ? null : atPlace(this.in(doc.buffer), place);
  }

  reason({ vaultId, path }: Pick<ErrandDoc, 'vaultId' | 'path'>, found: readonly FoundErrand[], index: number): Reason {
    if (vaultId === null) {
      return 'assistant.errand.unsaved';
    }
    if (this.running.has(keyOf(placeOf({ vaultId, path }, found, index)))) {
      return 'assistant.errand.running';
    }
    return this.ports.llmEnabled() ? null : 'assistant.errand.off';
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
