import { stringify } from 'yaml';
import { piaAccessKey } from './pia-access';
import { isAbsoluteSourcePath } from './source-path';
import { NOTE_FOLDER_KEYS } from './note-folders';
import type { WorkspaceDefinition } from './workspace';

/**
 * Writes a definition back as `.drey/workspace.md`: the frontmatter in a
 * fixed key order (id, name, icon, color, folders, docs, chats, daily,
 * templates, prompts, deny, pia, foreign, language),
 * empty keys left out, the purpose as body. Portable (req-508): a path is
 * written only when it is relative — an absolute one belongs to a device
 * (the registry's `paths`), never to the file. Round-trips with
 * `parseWorkspace` for every portable definition. `eol` is the line ending
 * of the file being replaced (req-50: a CRLF definition stays CRLF); LF for a
 * new one.
 */
export function serializeWorkspace(definition: WorkspaceDefinition, eol: '\n' | '\r\n' = '\n'): string {
  const data: Record<string, unknown> = { id: definition.id, name: definition.name };
  if (definition.icon !== '') {
    data['icon'] = definition.icon;
  }
  if (definition.color !== '') {
    data['color'] = definition.color;
  }
  // `folders`, `deny`, `pia` or `foreign` among the kept keys is one Drey could not read: it goes back as written, never as what was read of it.
  const held = (key: string): boolean => definition.other?.[key] !== undefined;
  if (definition.folders.length > 0 && !FOLDER_KEYS.some(held)) {
    data['folders'] = Object.fromEntries(
      definition.folders.map((folder) => [
        folder.name,
        {
          ...(folder.url !== undefined ? { url: folder.url } : {}),
          ...(folder.branch !== undefined ? { branch: folder.branch } : {}),
          ...portablePath(folder.path),
          ...(folder.readOnly === true ? { readonly: true } : {}),
        },
      ]),
    );
  }
  if (definition.docs !== undefined) {
    data['docs'] = `${definition.docs.source}:${definition.docs.folder}`;
  }
  if (definition.chats !== undefined && definition.chats !== '') {
    data['chats'] = definition.chats;
  }
  Object.assign(data, noteFolderKeys(definition), accessKeys(definition, held));
  if (definition.language !== undefined) {
    data['language'] = definition.language; // req-934: as the file or Settings set it (`projectLanguageKeyOf`)
  }
  // Keys this version does not know, after its own, as written — a newer Drey's key survives an older one's save.
  const kept = Object.entries(definition.other ?? {}).filter(([key]) => !(key in data)).map(([, text]) => text);
  const front = [stringify(data, { lineWidth: 0 }).trimEnd(), ...kept].join('\n');
  return documentText(front, definition.purpose, eol);
}

/** The keys that name a workspace's folders: today's, and the two older files hold. */
export const FOLDER_KEYS: readonly string[] = ['folders', 'repositories', 'references'];

/** `daily:`, `templates:`, `prompts:` — each only when set. */
function noteFolderKeys(definition: WorkspaceDefinition): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const key of NOTE_FOLDER_KEYS) {
    const folder = definition[key];
    if (folder !== undefined && folder !== '') {
      keys[key] = folder;
    }
  }
  return keys;
}

/** `deny:`, `pia:` and `foreign:`, each unless it is kept as written. */
const accessKeys = (definition: WorkspaceDefinition, held: (key: string) => boolean): Record<string, unknown> => ({
  ...(held('deny') ? {} : denyKey(definition)),
  ...(held('pia') ? {} : piaKey(definition)),
  ...(held('foreign') || (definition.foreign ?? []).length === 0 ? {} : { foreign: [...definition.foreign!] }),
});

/** `deny:` (req-676) — only when the workspace adds a pattern. */
function denyKey(definition: WorkspaceDefinition): { deny?: string[] } {
  return definition.deny !== undefined && definition.deny.length > 0 ? { deny: [...definition.deny] } : {};
}

/** `pia:` (req-814) — only when the right is not the initial one; its map sits under the one key, never beside it. */
function piaKey(definition: WorkspaceDefinition): { pia?: Record<string, unknown> } {
  const value = piaAccessKey(definition.pia);
  return Object.keys(value).length === 0 ? {} : { pia: value };
}

/** The fence, the purpose as body, every line ending `eol`. */
function documentText(front: string, purpose: string, eol: '\n' | '\r\n'): string {
  const body = purpose.replace(/\r\n/g, '\n').trim();
  const text = `---\n${front}\n---\n${body === '' ? '' : `${body}\n`}`;
  return eol === '\n' ? text : text.replace(/\n/g, '\r\n');
}

/** `{ path }` when the path is relative (a layout hint every device can use), else nothing. */
function portablePath(written: string | undefined): { path?: string } {
  return written !== undefined && written.trim() !== '' && !isAbsoluteSourcePath(written) ? { path: written.trim().replace(/\\/g, '/') } : {};
}
