/**
 * The bytes of a file a tool may read. The gates are the caller's before anything is opened; here they are asked once
 * more, because the way to the file may have become a link.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import type { ScopedVault, ToolScope } from './scope';
import { fail, refuse, type McpToolResult } from './types';

const missing = (error: unknown): boolean => ['ENOENT', 'ENOTDIR', 'EISDIR'].includes((error as { code?: string } | null)?.code ?? '');

/** The file was not opened; `answer` says why. */
export class NotOpened extends Error {
  constructor(readonly answer: McpToolResult) {
    super('not opened');
  }
}

/** For a `catch`: a {@link NotOpened} as the value it carries, any other error thrown on. */
export function openedOr(error: unknown): NotOpened {
  if (error instanceof NotOpened) {
    return error;
  }
  throw error;
}

/** The file's bytes, null when it is too large; rejects with {@link NotOpened}. */
export async function bytesOf(
  port: { bytes(path: string, vaultId: string): Promise<Uint8Array | null> },
  scope: ToolScope,
  { vault, path }: { readonly vault: ScopedVault; readonly path: string },
): Promise<Uint8Array | null> {
  const bytes = await port.bytes(path, vault.id).catch((error: unknown) => {
    if (missing(error)) {
      return undefined;
    }
    if (isLinkedFileRefusal(error)) {
      return error;
    }
    throw error;
  });
  const moved = await scope.readRefusal(vault.id, path);
  if (moved !== null) {
    throw new NotOpened(refuse(moved));
  }
  if (isLinkedFileRefusal(bytes)) {
    throw new NotOpened(refuse(`Error: ${path} is not read: ${bytes.message}.`));
  }
  if (bytes === undefined) {
    throw new NotOpened(fail(`Error: there is no file "${path}" in ${vault.name}. Check the path with vault_list: paths are vault-relative and include the folder.`));
  }
  return bytes;
}
