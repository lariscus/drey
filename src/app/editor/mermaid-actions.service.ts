import { Injectable, inject, signal } from '@angular/core';
import type { MermaidButton, MermaidPlace } from '@markdown-surface/live-preview';
import { splitSections } from '../../../shared/heading-sections';
import type { MermaidAction, MermaidBlock, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { createIconElement } from '../icons/icon';
import { docKey } from '../services/open-doc';
import { EditorService } from '../services/editor.service';
import { LogService } from '../services/log.service';

/** Which document a surface shows (`MarkdownSurface.setDocumentIdentity`). */
interface Shown {
  readonly path: string | null;
  readonly vaultId: string | null;
}

/** SDK 1.253: buttons of plugins at a drawn Mermaid block (`api.editor.registerMermaidActions`). */
@Injectable({ providedIn: 'root' })
export class MermaidActionsService {
  private readonly editor = inject(EditorService);
  private readonly log = inject(LogService);
  private readonly entries = signal<readonly (readonly MermaidAction[])[]>([]);

  register(actions: readonly MermaidAction[]): Unsubscribe {
    this.entries.update((list) => [...list, actions]);
    return () => this.entries.update((list) => list.filter((entry) => entry !== actions));
  }

  /** The buttons for a surface; `shown` is asked at every use, as a surface changes its document. */
  buttonsFor(shown: () => Shown): readonly MermaidButton[] {
    return this.entries()
      .flat()
      .map((action) => ({
        title: action.title,
        icon: () => createIconElement(action.icon),
        refusal: (place) => action.refusal(this.blockOf(place, shown)),
        run: (place) => void action.run(this.blockOf(place, shown)).catch((error: unknown) => this.log.record('error', `a button at a Mermaid block failed: ${String(error)}`)),
      }));
  }

  private blockOf(place: MermaidPlace, shown: () => Shown): MermaidBlock {
    const { path, vaultId } = shown();
    const inVault = path !== null && vaultId !== null;
    const line = place.text.slice(0, place.from).split('\n').length;
    return {
      source: place.source,
      mistake: place.mistake,
      isEditable: place.isEditable,
      heading: splitSections(place.text).filter((section) => section.level > 0 && section.line <= line).at(-1)?.heading.replace(/^#+\s*/, '') ?? null,
      note: inVault ? { path, vaultId } : null,
      isOutside: !inVault && this.editor.openDocs().some((doc) => doc.external === true && doc.path === path),
      replace: (markdown) => {
        const now = shown();
        return now.path === path && now.vaultId === vaultId ? place.replace(markdown) : inVault && this.replaceBehind(docKey(vaultId, path), place, markdown);
      },
    };
  }

  /** The note went behind another tab meanwhile: its text takes the change while it is still the same. */
  private replaceBehind(key: string, place: MermaidPlace, markdown: string): boolean {
    const doc = this.editor.docFor(key);
    if (doc?.bufferContent !== place.text) {
      return false;
    }
    const after = place.text.slice(0, place.from) + markdown + place.text.slice(place.to);
    this.editor.updateBuffer(key, after);
    return this.editor.docFor(key)?.bufferContent === after;
  }
}
