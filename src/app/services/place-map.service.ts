import { type EffectRef, Injectable, Injector, effect, inject, untracked } from '@angular/core';
import type { PlaceMapHost } from '@markdown-surface/place-map/place-map';
import { recordsForeign } from '../../../shared/foreign-record';
import { I18nService } from '../i18n';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { WorkspaceService } from '../workspace/workspace.service';
import { SettingsService } from './settings.service';
import { type MapNote, mapNoteKey, ShownMapsService } from './shown-maps.service';

/** Why a map loads only by a press, whatever the settings say. */
type Closed = 'private' | 'chat';

interface Watcher {
  readonly node: WeakRef<HTMLElement>;
  readonly redraw: () => void;
}

const isChat = (frontmatter: string): boolean => /^kind:\s*["']?chat\b/m.test(frontmatter) || recordsForeign(frontmatter);

/**
 * Which maps may load (ADR-0229). A press releases the maps of its note, in a chat the one map, until Drey closes. The
 * setting releases every note that lies in no private folder; a chat never, for it can hold what a private note says.
 */
@Injectable({ providedIn: 'root' })
export class PlaceMapService {
  private readonly i18n = inject(I18nService);
  private readonly settings = inject(SettingsService);
  private readonly maps = inject(ShownMapsService);
  private readonly injector = inject(Injector);
  private readonly released = new Set<string>();
  /** Whether every model may read the note, as the read point of the main process says; false until it did. */
  private readonly open = new Map<string, boolean>();
  private readonly asked: MapNote[] = [];
  private marks: EffectRef | null = null;
  private watchers: Watcher[] = [];

  constructor() {
    effect(() => {
      this.isAlways();
      untracked(() => this.tell());
    });
  }

  /** The maps of a note. */
  forNote(note: MapNote, frontmatter: string): PlaceMapHost {
    const chat = isChat(frontmatter);
    return this.host(mapNoteKey(note), () => (chat ? 'chat' : this.isOpenNote(note) ? null : 'private'));
  }

  /** One map of an answer. */
  forAnswer(source: string): PlaceMapHost {
    return this.host(`answer ${source}`, () => 'chat');
  }

  private host(key: string, closed: () => Closed | null): PlaceMapHost {
    return {
      key,
      t: (id, params) => this.i18n.t(id, params),
      isShown: () => this.released.has(key) || (this.isAlways() && closed() === null),
      show: () => {
        this.released.add(key);
        this.tell();
      },
      alwaysRefusal: () => {
        const why = closed();
        return why === null ? null : this.i18n.t(why === 'chat' ? 'map.always_chat' : 'map.always_private');
      },
      showAlways: () => void this.settings.alwaysShowMapsNow(),
      watch: (node, redraw) => this.watchers.push({ node: new WeakRef(node), redraw }),
      movedTo: (source) => this.maps.movedTo(key, source),
      stands: (map, moved) => this.maps.set(key, map, moved),
      hidden: (source) => this.maps.delete(key, source),
      open: (address) => void window.dreyApi.openExternal(address),
    };
  }

  private isAlways(): boolean {
    return this.settings.config()?.editor.alwaysShowMaps ?? false;
  }

  private isOpenNote(note: MapNote): boolean {
    const key = mapNoteKey(note);
    if (!this.open.has(key)) {
      this.open.set(key, false);
      this.asked.push(note);
      this.followMarks();
      void this.judge(note);
    }
    return this.open.get(key) === true;
  }

  private async judge(note: MapNote): Promise<void> {
    const { path, vaultId } = note;
    const isOpen = path !== null && typeof vaultId === 'string' && (await window.dreyApi.isOpenToModels(path, vaultId).catch(() => false));
    if (this.open.get(mapNoteKey(note)) !== isOpen) {
      this.open.set(mapNoteKey(note), isOpen);
      this.tell();
    }
  }

  /** A folder can be marked private while a map of it stands there. */
  private followMarks(): void {
    this.marks ??= effect(
      () => {
        this.injector.get(WorkspaceService).state();
        untracked(() => this.asked.forEach((note) => void this.judge(note)));
      },
      { injector: this.injector },
    );
  }

  private tell(): void {
    this.watchers = this.watchers.filter(({ node }) => node.deref() !== undefined);
    for (const { redraw } of [...this.watchers]) {
      redraw();
    }
  }
}
