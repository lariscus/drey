/**
 * The owner's prompt files as text from others (ADR-0152): a prompt layer of his, and a prompt of the `/` menu he sent,
 * where the file lies in a folder he marked. The window puts a prompt's text into the message and keeps no path, so a
 * prompt counts when a longer line of it stands in the message.
 */
import type { ComposedPrompt } from '../../../packages/workspace/src/prompts';
import { foreignFolderOf, foreignLabel, vaultAccessOf, type AccessWorkspace } from '../../../shared/vault-tools';

export interface PromptSourcePorts {
  readonly workspaces: () => Promise<readonly (AccessWorkspace & { readonly sources: readonly { readonly name: string; readonly path: string; readonly vaultId: string }[] })[]>;
  /** The prompts folder of the vault in front; null without one. */
  readonly folder: () => Promise<{ readonly vaultId: string; readonly dir: string } | null>;
  /** The Markdown files of the vault, and the text of one. */
  readonly list: (vaultId: string) => Promise<readonly string[]>;
  readonly read: (vaultId: string, path: string) => Promise<string>;
}

/** Shorter lines ("Summarize this.") say nothing about where they come from. */
const TELLING = 24;

const slashes = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '');

/** Whether `message` holds a telling line of the prompt file `text`. */
export function holdsPrompt(message: string, text: string): boolean {
  return text.split(/\r?\n/).some((line) => line.trim().length >= TELLING && message.includes(line.trim()));
}

/** The marked folders whose prompt files ride along with a message, as the owner reads their names. */
export async function promptSources(ports: PromptSourcePorts, message: string, layers: readonly ComposedPrompt[]): Promise<readonly string[]> {
  const workspaces = await ports.workspaces();
  const access = vaultAccessOf(workspaces, true);
  if (access?.foreign === undefined) {
    return [];
  }
  const known = workspaces.flatMap(({ sources }) => sources);
  const labelOf = (vaultId: string, path: string): readonly string[] => {
    const folder = foreignFolderOf(access, vaultId, path);
    return folder === null ? [] : [foreignLabel(known.find((source) => source.vaultId === vaultId)?.name ?? vaultId, folder)];
  };
  const ofLayers = layers.flatMap(({ sources }) => sources).flatMap(({ path }) => {
    const file = path === null ? '' : slashes(path);
    return known.flatMap((source) => {
      const root = `${slashes(source.path)}/`;
      return file.toLowerCase().startsWith(root.toLowerCase()) ? labelOf(source.vaultId, file.slice(root.length)) : [];
    });
  });
  const at = await ports.folder();
  const marked = at === null ? [] : (await ports.list(at.vaultId)).filter((path) => path.startsWith(`${at.dir}/`) && labelOf(at.vaultId, path).length > 0);
  const sent: string[] = [];
  for (const path of marked) {
    if (holdsPrompt(message, await ports.read(at!.vaultId, path))) {
      sent.push(...labelOf(at!.vaultId, path));
    }
  }
  return [...new Set([...ofLayers, ...sent])];
}
