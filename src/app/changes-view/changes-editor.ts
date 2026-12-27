import { inject } from '@angular/core';
import { ViewPlugin } from '@codemirror/view';
import { changesView } from '@markdown-surface/changes';
import { proposalsView } from '@markdown-surface/changes/proposals';
import { EditorExtensionRegistry } from '../plugin-host';
import { docKey } from '../services/open-doc';
import { ChangesViewService } from './changes-view.service';

/** Puts the drawing of a note's changes on every document surface; run once at bootstrap, like the comments'. */
export function registerChangesView(): void {
  const changes = inject(ChangesViewService);
  inject(EditorExtensionRegistry).register('core', 'document', (context) => {
    const keyOf = (): string | null => {
      const path = context.path();
      return path === null ? null : docKey(context.vaultId(), path);
    };
    return [
      changesView(changes.config(keyOf)),
      proposalsView(changes.proposalsConfig(keyOf)),
      // A document loaded into the surface makes its plugins anew, so this runs for each.
      ViewPlugin.define((view) => ({ destroy: changes.attach(view, keyOf) })),
    ];
  });
}
