import type {
  ContextMenuItem,
  DreyPluginApi,
  PluginRendererModule,
} from '../../../shared/plugin-api/renderer';
import {
  DIAGRAM_SUFFIXES,
  baseName,
  diagramCandidatesInLine,
  diagramFromAssetUrl,
  docKeyFor,
  emptyDiagram,
  isPictureDiagram,
  newDiagramTarget,
  parseDocKey,
  pictureFormat,
  type DiagramRef,
  type PictureFormat,
} from './diagram-file.js';
import { vaultOpts } from './diagram-store.js';
import { DiagramTabs } from './diagram-tabs.js';
import { embedBehind, embedSpot, isInFront, type EmbedSpot } from './embed-spot.js';
import { MermaidToDrawing } from './mermaid-action.js';
import { diagramSlashExtension, type SlashEmbed } from './slash.js';

/**
 * The diagrams plugin (ADR-0064): `.drawio.svg` / `.drawio.png` /
 * `.drawio` files open in a tab holding the bundled draw.io editor (an
 * iframe over `plugin://drawio/webapp/`, offline), saved automatically.
 * The two picture formats are ordinary pictures to the rest of the app, so
 * embedding one in a note is the existing image embed; this plugin adds
 * the ways in -- the file opener, "Edit diagram" on an embedded picture,
 * "Insert diagram" (the formatting bar's Insert menu, `/diagram`) and "New
 * diagram" -- and the setting for which picture format a new diagram gets.
 */

const KIND = 'drawio';
/** The plugin's own setting: the picture format of a new diagram. */
const FORMAT_SETTING = 'newDiagramFormat';

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const tabs = new DiagramTabs(api);
    // SDK 1.106 (req-654): the tab names its file, so the Comments panel shows Pia's change records for it.
    const openDiagram = (ref: DiagramRef): void =>
      api.documents.addDoc(KIND, docKeyFor(ref), baseName(ref.path), ref.vaultId === null ? undefined : { file: { vaultId: ref.vaultId, path: ref.path } });

    api.ui.registerDocKind({
      kind: KIND,
      icon: 'shapes',
      // The key is the whole state: vault + path.
      serialize: () => null,
      restore: (key) => {
        const ref = parseDocKey(key);
        if (ref !== null) {
          openDiagram(ref);
        }
      },
      statusText: (key) => parseDocKey(key)?.path ?? null,
      mount: (el, key) => tabs.mount(el, key),
      flush: () => tabs.flush(),
      settle: (file) => tabs.settle(file),
    });

    api.documents.registerFileOpener({
      extensions: DIAGRAM_SUFFIXES,
      open: (path, vaultId) => openDiagram({ path, vaultId }),
    });

    const newFormat = async (): Promise<PictureFormat> =>
      pictureFormat(await api.settings.get<string>(FORMAT_SETTING).catch(() => undefined));

    /**
     * The caret insert reaches the editor on its next render; the diagram
     * tab must not take the editor's place before it landed.
     */
    const insertAtCaret = async ({ path, vaultId }: EmbedSpot, markdown: string): Promise<void> => {
      if (!api.documents.insertAtCursor(markdown)) {
        return;
      }
      for (let frame = 0; frame < 30; frame++) {
        if (api.documents.get(path, vaultId === null ? undefined : { vaultId })?.buffer.includes(markdown) === true) {
          return;
        }
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    };

    /**
     * Creates a blank diagram beside the focused note (the vault root's
     * `attachments/` without one), embeds it, then opens its editor tab --
     * in that order, because the tab may replace the note's editor.
     * `embed`: `'caret'` inserts at the caret, the slash menu replaces the
     * typed text and places the Markdown itself, `null` creates the file only.
     */
    const createDiagram = async (embed: 'caret' | SlashEmbed | null): Promise<void> => {
      const note = embedSpot(api.documents, embed === 'caret' || embed === null ? undefined : embed);
      if ((await api.vault.listVaults()).length === 0) {
        api.commands.run('workspace.new'); // Nowhere to put a file yet.
        return;
      }
      const format = await newFormat();
      const target = newDiagramTarget(note?.path ?? null, new Date(), format);
      const ref: DiagramRef = { path: target.path, vaultId: note?.vaultId ?? null };
      const opts = { ...vaultOpts(ref), announce: true };
      try {
        const blank = await emptyDiagram(format);
        if (typeof blank === 'string') {
          await api.vault.writeFile(ref.path, blank, opts);
        } else {
          await api.vault.writeBinary(ref.path, blank, opts);
        }
      } catch (error) {
        await api.ui.showMessage(
          `Could not create the diagram: ${error instanceof Error ? error.message : String(error)}`,
          'New diagram',
        );
        return;
      }
      const markdown = `![diagram](${target.reference})`;
      if (note !== null && embed !== null) {
        if (!isInFront(api.documents, note)) {
          if (!embedBehind(api.documents, note, markdown)) {
            await api.ui.showMessage(api.i18n.t('drawio.not_embedded', { note: note.path, markdown }), api.i18n.t('drawio.rail.new'));
          }
        } else if (embed === 'caret') {
          await insertAtCaret(note, markdown);
        } else {
          embed.place(markdown);
        }
      }
      openDiagram(ref);
    };

    api.commands.register({
      id: 'drawio.new',
      label: 'New diagram',
      run: () => void createDiagram(null),
    });
    api.ui.registerMenuContributions([
      { menu: 'file', label: 'New diagram', commandId: 'drawio.new' },
    ]);
    // req-493: New diagram on the left rail.
    api.ui.registerRailItem({ id: 'new', icon: 'shapes', label: api.i18n.t('drawio.rail.new'), order: 30, opens: { kind: 'command', commandId: 'drawio.new' } });

    // The formatting bar's Insert-menu row and the slash menu's entry.
    api.editor.registerToolbarButtons([
      { icon: 'shapes', title: 'Insert diagram', run: () => void createDiagram('caret') },
    ]);
    api.editor.registerMermaidActions([new MermaidToDrawing(api, openDiagram)]);
    api.editor.registerExtension('document', () =>
      diagramSlashExtension(api, createDiagram),
    );

    /** Opens the first candidate that exists (note-relative before vault-root). */
    const openFirstExisting = async (
      candidates: readonly string[],
      vaultId: string | null,
    ): Promise<void> => {
      const files = await api.vault
        .listFiles(vaultId === null ? undefined : { vaultId })
        .catch(() => []);
      const known = new Set<string>();
      const walk = (entries: readonly { relativePath: string; children?: unknown }[]): void => {
        for (const entry of entries) {
          known.add(entry.relativePath);
          if (Array.isArray(entry.children)) {
            walk(entry.children as { relativePath: string; children?: unknown }[]);
          }
        }
      };
      walk(files);
      const path = candidates.find((candidate) => known.has(candidate)) ?? candidates[0];
      openDiagram({ path, vaultId });
    };

    api.editor.registerContextMenuItems((target) => {
      const items: ContextMenuItem[] = [];
      if (target.surface === 'image') {
        if (isPictureDiagram(target.imagePath)) {
          items.push({
            label: 'Edit diagram',
            run: () => openDiagram({ path: target.imagePath, vaultId: target.vaultId ?? null }),
          });
        }
        return items;
      }
      // The click may land on the picture's chrome (the resize grip covers
      // a small picture entirely), so look from the embed, not the node.
      const image =
        target.target instanceof HTMLImageElement
          ? target.target
          : (target.target.closest('.lp-image') ?? target.target).querySelector('img');
      const embedded = image === null ? null : diagramFromAssetUrl(image.src);
      if (embedded !== null) {
        items.push({ label: 'Edit diagram', run: () => openDiagram(embedded) });
      } else if (target.docPath !== null && target.lineText !== null) {
        // Not on the picture itself -- its revealed source, or the box
        // around a very small picture: take the diagram from the line.
        const note = api.documents.get(target.docPath);
        const candidates = note === null ? [] : diagramCandidatesInLine(target.lineText, note.path);
        if (candidates.length > 0) {
          const vaultId = note?.vaultId ?? null;
          items.push({
            label: 'Edit diagram',
            run: () => void openFirstExisting(candidates, vaultId),
          });
        }
      }
      return items;
    });

    api.ui.registerSettingsPage({
      id: 'drawio',
      label: api.i18n.t('drawio.settings.label'),
      hint: api.i18n.t('drawio.settings.hint'),
      placement: 'plugins',
      entries: [{ key: 'drawio.format', label: api.i18n.t('drawio.settings.format') }],
      mount: (body) => {
        const card = api.ui.settings.card();
        const row = card.row({ label: api.i18n.t('drawio.settings.format'), key: 'drawio.format' });
        const select = row.select({
          value: 'svg',
          options: [
            { value: 'svg', label: 'SVG (.drawio.svg)' },
            { value: 'png', label: 'PNG (.drawio.png)' },
          ],
          onChange: (value) => {
            void api.settings.set(FORMAT_SETTING, pictureFormat(value));
          },
        });
        body.append(card.element);
        void newFormat().then((format) => (select.value = format));
        return () => card.element.remove();
      },
    });
  },
};

export default plugin;
