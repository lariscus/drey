import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Place } from '../shared/functions/function-picture';
import type { Project } from '../shared/messages';

const DOCUMENTS_VIEW = 'notes';
/** The documents must stand on screen before one can scroll to a line. */
const SHOWN_MS = 120;

/** Opens a file of a project at a line, in the open folder it lies in. */
export class OpenCode {
  private hasOpened = false;

  constructor(private readonly api: DreyPluginApi) {}

  /** Where Drey finds a file; null = no open folder has it. */
  private placeOf(project: Project | null, file: string): { readonly vaultId: string; readonly path: string } | null {
    const folder = project?.folders.find(({ path }) => path === '' || file.startsWith(`${path}/`));
    return folder === undefined ? null : { vaultId: folder.vaultId, path: folder.path === '' ? file : file.slice(folder.path.length + 1) };
  }

  /** Why a file cannot be opened; null = it can. */
  closed(project: Project | null, file: string): string | null {
    return this.placeOf(project, file) === null ? this.api.i18n.t('architecture.open.outside') : null;
  }

  async open(project: Project | null, { file, line }: Place): Promise<void> {
    const place = this.placeOf(project, file);
    if (place === null) {
      return;
    }
    const open = async (): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, SHOWN_MS));
      await this.api.documents.open(place.path, line, { vaultId: place.vaultId });
    };
    this.api.ui.switchView(DOCUMENTS_VIEW);
    try {
      await open();
      if (!this.hasOpened) {
        // The first file of a session makes the editor, which then forgets the line it was given.
        this.hasOpened = true;
        await open();
      }
    } catch (error) {
      console.error('[architecture]', error);
      this.api.ui.toast({ text: this.api.i18n.t('architecture.open.failed', { path: file }) });
    }
  }
}
