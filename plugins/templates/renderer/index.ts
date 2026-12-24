import type {
  DreyPluginApi,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import type { TemplateRename } from '../main/index.js';
import { TemplateLibrary, type TemplateEntry } from './library.js';
import { openTemplatePickerAt } from './picker.js';
import { templateSlashExtension } from './slash.js';

/** A caret-sized box in the middle of the window: the picker's anchor when no caret is on screen. */
function windowCentre(): { left: number; top: number; bottom: number } {
  const left = Math.round(window.innerWidth / 2 - 160);
  const top = Math.round(window.innerHeight / 3);
  return { left, top, bottom: top };
}

/**
 * Where the focused editor's caret is: CodeMirror mirrors its selection into
 * the DOM selection while it has the focus, so the selection's rectangle is
 * the caret's. Null when nothing editable has the focus.
 */
function caretAnchor(): { left: number; top: number; bottom: number } | null {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0) {
    return null;
  }
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0 && rect.left === 0 && rect.top === 0) {
    return null;
  }
  return { left: rect.left, top: rect.top, bottom: rect.bottom };
}

/**
 * The Templates plugin (ADR-0044; reduced by req-527): the plain
 * templates of the vault's templates folder, inserted at the caret through
 * one picker — the slash menu's *Template…* row (and typed names), `Mod+T`,
 * the palette's *Insert template…* and the editor `⋯` menu's *Template…*
 * (req-629). The prompts folder and `entry.md`
 * are not templates here; prompts start from the Assistant's composer. No
 * panel, no snippets, no Settings page: both folders are fields in
 * Settings → Workspace.
 */
const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const library = new TemplateLibrary(api);
    // Known before the command runs: its picker takes the keys at once.
    let noWorkspace = false;
    const reload = (): void => {
      void library.reload();
      void api.vault.listVaults().then((vaults) => (noWorkspace = vaults.length === 0), () => undefined);
    };
    reload();
    api.vault.onChanged(reload);
    api.backend.on('renamed', (data) => library.followRename(data as TemplateRename));

    /** What a picker opened now does with its pick: the note is the one it was opened for. */
    const picking = (): ((entry: TemplateEntry) => void) => {
      const into = library.target();
      return (entry) => {
        void library.insert(entry.relativePath, into).then((result) => {
          // Through the app's dialog, never `window.alert` (electron#41602).
          if (!result.ok && result.message !== undefined) {
            void api.ui.showMessage(result.message, api.i18n.t('templates.insert_failed'));
          }
        });
      };
    };

    // -- Mod+T and the palette -> the same picker, at the caret -----------------
    api.commands.register({
      id: 'template.insert',
      label: api.i18n.t('templates.command.insert'),
      keybinding: 'Mod+T',
      run: () => {
        if (noWorkspace) {
          api.commands.run('workspace.new'); // No folder that could hold a template yet.
          return;
        }
        const focused = document.activeElement as HTMLElement | null;
        openTemplatePickerAt(api, library, caretAnchor() ?? windowCentre(), picking(), () => focused?.focus());
      },
    });

    // -- the editor's ⋯ menu: Template… runs the same command (req-629) -------
    api.ui.registerMenuContributions([
      { menu: 'editor-more', label: api.i18n.t('templates.menu.insert'), commandId: 'template.insert' },
    ]);

    // -- the `/` menu's Template… row and typed names (milestone 43, req-527) ---
    api.editor.registerExtension('document', () =>
      templateSlashExtension(api, library, (view, pos) => {
        const at = view.coordsAtPos(pos) ?? view.dom.getBoundingClientRect();
        // Closing without a pick hands the keys back to the note.
        openTemplatePickerAt(api, library, at, picking(), () => view.focus());
      }),
    );
  },
};

export default plugin;
