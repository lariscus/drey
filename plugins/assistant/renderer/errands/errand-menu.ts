/** The errands of a note in its head: how many there are, and each of them in full, to start one or all. */
import type { MetaBarMenu } from '../../../../shared/plugin-api/renderer';
import { placeOf, type ErrandPlace } from '../../../../shared/errands/place';
import type { ErrandDoc, OpenErrands } from './open-errands.js';

export interface ErrandMenuPorts {
  t(key: 'assistant.errand.off' | 'assistant.errand.running' | 'assistant.errand.unsaved' | 'assistant.errand.start_all'): string;
  setMenu(vaultId: string, path: string, menu: MetaBarMenu | null): void;
  /** Known to lie in a folder with text from others: each errand is read before it starts, so there is no *Start all*. */
  foreign(note: ErrandDoc): boolean;
  start(places: readonly ErrandPlace[]): void;
}

export class ErrandMenu {
  private readonly shown = new Map<string, { readonly vaultId: string; readonly path: string; readonly drawn: string }>();

  constructor(
    private readonly errands: OpenErrands,
    private readonly ports: ErrandMenuPorts,
  ) {}

  refresh(): void {
    const seen = new Set<string>();
    for (const doc of this.errands.notes()) {
      const { vaultId, path } = doc;
      const found = vaultId === null ? [] : this.errands.in(doc.buffer);
      if (vaultId === null || found.length === 0) {
        continue;
      }
      const key = `${vaultId}\u0000${path}`;
      seen.add(key);
      const reasons = found.map((_errand, index) => this.errands.reason(doc, found, index));
      const foreign = this.ports.foreign(doc);
      const drawn = JSON.stringify([foreign, found.map(({ line, at, words }, index) => [line, at, words, reasons[index]])]);
      if (this.shown.get(key)?.drawn !== drawn) {
        this.shown.set(key, { vaultId, path, drawn });
        const places = found.map((_errand, index) => placeOf({ vaultId, path }, found, index));
        this.ports.setMenu(vaultId, path, this.menuOf({ places, words: found.map(({ words }) => words), reasons, foreign }));
      }
    }
    for (const [key, { vaultId, path }] of [...this.shown]) {
      if (!seen.has(key)) {
        this.shown.delete(key);
        this.ports.setMenu(vaultId, path, null);
      }
    }
  }

  private menuOf(note: { readonly places: readonly ErrandPlace[]; readonly words: readonly string[]; readonly reasons: readonly ReturnType<OpenErrands['reason']>[]; readonly foreign: boolean }): MetaBarMenu {
    const { places, words, reasons, foreign } = note;
    const { t, start } = this.ports;
    const ready = places.filter((_place, index) => reasons[index] === null);
    const all = {
      id: 'all',
      text: t('assistant.errand.start_all'),
      count: places.length,
      ...(ready.length === 0 ? { disabled: t(reasons.find((reason) => reason !== null) ?? 'assistant.errand.running') } : {}),
      run: () => start(ready),
    };
    const each = places.map((place, index) => {
      const reason = reasons[index]!;
      return { id: String(index), text: words[index]!, ...(reason === null ? {} : { disabled: t(reason) }), run: () => start([place]) };
    });
    return {
      labelKey: 'assistant.errand.count',
      titleKey: 'assistant.errand.menu',
      params: { count: places.length },
      icon: 'play',
      groups: foreign || places.length < 2 ? [each] : [[all], each],
    };
  }
}
