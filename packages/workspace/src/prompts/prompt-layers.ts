import { lineDifference } from './line-difference';
import { parseLayerFile, type LayerFile } from './layer-file';
import { promptFileName, type ShippedPrompt } from './shipped-prompt';

/**
 * req-842: a shipped default with two layers on top — the owner's personal layer
 * (`.drey/prompts/` in the *New workspaces in* folder) and the workspace's (`<main folder>/.drey/prompts/`),
 * composed in that order. A layer adds by default; it replaces only when its file says `mode: replace`,
 * and then it names the default's version it replaced (`drey-prompt-version:`). A replaced default that
 * has moved on since gives a notice with the difference. Host-neutral: the host hands in the files and
 * the two folders, so the Assistant, the engine and Electron compose the same bytes.
 */

/** Where the layers are read; the host reads them (the Assistant through Drey, the engine from disk). */
export interface PromptLayerFiles {
  /** The file's text; null when it does not exist or cannot be read. */
  read(path: string): Promise<string | null>;
}

/** The two layer folders, absolute; null = that layer is not there (no workspace, before the first one). */
export interface PromptLayerDirs {
  readonly personal: string | null;
  readonly workspace: string | null;
}

export type PromptLayerName = 'personal' | 'workspace';

/** A replaced default that moved on: what the owner is told. */
export interface PromptNotice {
  readonly id: string;
  readonly layer: PromptLayerName;
  /** The layer file, absolute. */
  readonly path: string;
  /** The default's version the file says it replaced; 0 when it names none. */
  readonly replaced: number;
  readonly shipped: number;
  /** The changed lines from the owner's text (`- `) to the current default (`+ `). */
  readonly difference: string;
  /** req-847: the owner's text as the file holds it (its body), for *Show difference*. */
  readonly text: string;
}

/** One layer that took part, for a settings line or a log. */
export interface PromptSource {
  readonly layer: 'default' | PromptLayerName;
  readonly mode: 'add' | 'replace';
  readonly path: string | null;
}

export interface ComposedPrompt {
  readonly id: string;
  readonly text: string;
  readonly sources: readonly PromptSource[];
  readonly notices: readonly PromptNotice[];
}

/** One layer as read: its name, file and parsed content. */
export interface ReadLayer {
  readonly layer: PromptLayerName;
  readonly path: string;
  readonly file: LayerFile;
}

/** Pure: the default, then each layer in order — added after a blank line, or put in its place. */
export function composeLayers(shipped: ShippedPrompt, layers: readonly ReadLayer[]): ComposedPrompt {
  let text = shipped.text;
  const sources: PromptSource[] = [{ layer: 'default', mode: 'add', path: null }];
  const notices: PromptNotice[] = [];
  for (const { layer, path, file } of layers) {
    if (file.body === '') {
      continue;
    }
    sources.push({ layer, mode: file.mode, path });
    if (file.mode === 'add') {
      text = `${text}\n\n${file.body}`;
      continue;
    }
    text = file.body;
    if (file.replaced < shipped.version) {
      notices.push({ id: shipped.id, layer, path, replaced: file.replaced, shipped: shipped.version, difference: lineDifference(file.body, shipped.text), text: file.body });
    }
  }
  return { id: shipped.id, text, sources, notices };
}

/** A folder and a file name joined with a forward slash, which every host's file API takes. */
export function layerPath(dir: string, id: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${promptFileName(id)}`;
}

/** Composes one shipped prompt over the layers the host's folders hold. */
export class PromptLibrary {
  constructor(private readonly files: PromptLayerFiles) {}

  async compose(shipped: ShippedPrompt, dirs: PromptLayerDirs): Promise<ComposedPrompt> {
    const layers: ReadLayer[] = [];
    for (const layer of ['personal', 'workspace'] as const) {
      const dir = dirs[layer];
      if (dir === null) {
        continue;
      }
      const path = layerPath(dir, shipped.id);
      const raw = await this.files.read(path).catch(() => null);
      if (raw !== null) {
        layers.push({ layer, path, file: parseLayerFile(raw) });
      }
    }
    return composeLayers(shipped, layers);
  }
}
