import { inject } from '@angular/core';
import { ViewPlugin } from '@codemirror/view';
import { EditorExtensionRegistry } from '../plugin-host';
import { docKey } from '../services/open-doc';
import { changeMargin } from './change-margin';
import { ChangesViewService } from './changes-view.service';

/** Puts the drawing of a note's changes on every document surface; run once at the start. */
export function registerChangesView(): void {
  const changes = inject(ChangesViewService);
  inject(EditorExtensionRegistry).register('core', 'document', (context) => {
    const keyOf = (): string | null => {
      const path = context.path();
      return path === null ? null : docKey(context.vaultId(), path);
    };
    return [changeMargin(), ViewPlugin.define((view) => ({ destroy: changes.attach(view, keyOf) }))];
  });
}
