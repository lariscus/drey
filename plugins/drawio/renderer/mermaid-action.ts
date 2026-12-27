import type { DreyPluginApi, MermaidAction, MermaidBlock } from '../../../shared/plugin-api/renderer';
import type { MadeDrawing } from '../../../shared/plugin-api/drawings';
import { drawingName } from '../../../shared/drawing/drawing-name';
import { baseName, type DiagramRef } from './diagram-file.js';

/**
 * *Edit as draw.io drawing* at a drawn Mermaid block (ADR-0184): Drey makes the drawing out of sight, keeps it beside
 * the note, shows it in the block's place and opens its editor. One Undo in the note brings the Mermaid text back.
 */
export class MermaidToDrawing implements MermaidAction {
  readonly icon = 'shapes';
  readonly title: string;
  private hasEditor = true;
  private isMaking = false;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly open: (ref: DiagramRef) => void,
  ) {
    this.title = api.i18n.t('drawio.from_mermaid');
    void api.backend.invoke('hasEditor').then(
      (has) => (this.hasEditor = has === true),
      () => (this.hasEditor = false),
    );
  }

  refusal(block: MermaidBlock): string | null {
    const { t } = this.api.i18n;
    if (!this.hasEditor) {
      return t('drawio.no_editor');
    }
    if (block.mistake !== null) {
      return t('drawio.from_mermaid.mistake');
    }
    if (block.note === null) {
      return t(block.isOutside ? 'drawio.from_mermaid.outside' : 'drawio.from_mermaid.unsaved');
    }
    if (!block.isEditable) {
      return t('drawio.from_mermaid.read_only');
    }
    return this.isMaking ? t('drawio.from_mermaid.making') : null;
  }

  async run(block: MermaidBlock): Promise<void> {
    const { note } = block;
    if (note === null || this.isMaking) {
      return;
    }
    this.isMaking = true;
    try {
      const file = await this.keep(block, note);
      if (file !== null) {
        await this.show(block, note, file);
      }
    } catch (error) {
      this.failed(error instanceof Error ? error.message : String(error));
    } finally {
      this.isMaking = false;
    }
  }

  /** Makes the drawing and writes it beside the note, never over a file that is there; the path from the note to it. */
  private async keep(block: MermaidBlock, note: NonNullable<MermaidBlock['note']>): Promise<string | null> {
    const made = (await this.api.backend.invoke('fromMermaid', { source: block.source })) as MadeDrawing;
    if ('mistake' in made) {
      this.failed(made.mistake);
      return null;
    }
    const name = drawingName(block.heading ?? baseName(note.path).replace(/\.[^.]+$/, ''));
    return this.api.vault.saveAsset(new TextEncoder().encode(made.svg), 'drawio.svg', note.path, { vaultId: note.vaultId, name });
  }

  private async show(block: MermaidBlock, note: NonNullable<MermaidBlock['note']>, file: string): Promise<void> {
    const markdown = `![diagram](${file})`;
    if (!block.replace(markdown)) {
      await this.api.ui.showMessage(this.api.i18n.t('drawio.not_embedded', { note: note.path, markdown }), this.title);
      return;
    }
    await this.landed(note, markdown);
    this.open({ path: note.path.slice(0, note.path.lastIndexOf('/') + 1) + file, vaultId: note.vaultId });
  }

  /** The editor's tab may take the note's place; the change must be in the note's text before. */
  private async landed({ path, vaultId }: NonNullable<MermaidBlock['note']>, markdown: string): Promise<void> {
    for (let frame = 0; frame < 30 && this.api.documents.get(path, { vaultId })?.buffer.includes(markdown) === false; frame++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }

  private failed(reason: string): void {
    this.api.ui.toast({ kind: 'error', text: this.api.i18n.t('drawio.from_mermaid.failed', { reason }) });
  }
}
