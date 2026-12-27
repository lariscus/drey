import type { DreyPluginApi, TerminalFileLink } from '../../../shared/plugin-api/renderer';
import type { LocatedFile, LocatePayload } from '../shared/protocol';

/**
 * A file and line in the output as a link: main says whether it is a file of the open workspace, and is asked again at
 * the press, so nothing opens that is gone meanwhile. `opening` runs before the tab comes up.
 */
export async function fileLink(api: DreyPluginApi, { path, line }: TerminalFileLink, folder: string, opening: () => void): Promise<(() => void) | null> {
  const find = async (): Promise<LocatedFile | null> =>
    (await api.backend.invoke('locate', { path, folder } satisfies LocatePayload)) as LocatedFile | null;
  if ((await find()) === null) {
    return null;
  }
  return () =>
    void find().then(async (file) => {
      if (file !== null) {
        opening();
        await api.documents.open(file.path, line, { vaultId: file.vaultId });
      }
    });
}
