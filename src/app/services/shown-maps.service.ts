import { Injectable } from '@angular/core';
import type { ShownMap } from '../../../shared/place-map';

/** A note as a surface shows it; without a path it has no file yet. */
export interface MapNote {
  readonly path: string | null;
  readonly vaultId?: string | null;
}

export const mapNoteKey = ({ path, vaultId }: MapNote): string => `note ${vaultId ?? ''}:${path ?? ''}`;

interface Standing {
  readonly key: string;
  readonly map: ShownMap;
  /** The owner moved it; else it shows all places. */
  readonly moved: boolean;
}

/** The maps that are shown, by what is released together and the text of the block: where they stand, for when they are drawn again and for an export. */
@Injectable({ providedIn: 'root' })
export class ShownMapsService {
  private readonly standing = new Map<string, Standing>();

  set(key: string, map: ShownMap, moved: boolean): void {
    this.standing.set(at(key, map.source), { key, map, moved });
  }

  delete(key: string, source: string): void {
    this.standing.delete(at(key, source));
  }

  /** Where the owner moved this map. */
  movedTo(key: string, source: string): ShownMap | null {
    const found = this.standing.get(at(key, source));
    return found?.moved === true ? found.map : null;
  }

  /** The maps of a note as they stand, for its export. */
  of(note: MapNote): readonly ShownMap[] {
    return [...this.standing.values()].filter(({ key }) => key === mapNoteKey(note)).map(({ map }) => map);
  }
}

const at = (key: string, source: string): string => `${key}\n${source}`;
