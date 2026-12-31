/**
 * Which picture stands beside an answer of a question card (ADR-0228). The model names a file or the line of a look; the
 * one read point says whether its reader may know the file, as for every tool, and one of a *Private* folder binds the chat.
 */
import { pictureAsked, type OptionPicture } from '../../../shared/pictures';
import type { ReadJudge } from './replay-access';

export interface QuestionPictureDeps {
  readonly judge: ReadJudge;
  readonly mayReadPrivate: boolean;
  /** The vaults this turn reaches, the one in front first. */
  readonly vaults: readonly { readonly id: string; readonly name: string }[];
  readonly onPrivate: () => Promise<void>;
}

/** The picture `text` names; a string says why there is none. */
export type FindPicture = (text: string) => Promise<OptionPicture | string>;

/** Where pictures come from that lie in no vault: their line names no file to judge. */
const NO_VAULT: ReadonlySet<string> = new Set(['ability', 'web']);

export function questionPictures({ judge, mayReadPrivate, vaults, onPrivate }: QuestionPictureDeps): FindPicture {
  return async (text) => {
    const asked = pictureAsked(text);
    if (asked === null) {
      return 'it is neither the path of a png, jpg, webp or gif file nor the whole [picture ...] line of a look';
    }
    const { path, vault, looked } = asked;
    if (looked !== undefined && vault !== undefined && NO_VAULT.has(vault)) {
      return { vaultId: vault, path, ...looked };
    }
    let why = 'this chat reaches no such vault';
    for (const { id } of vaults.filter(({ id: known, name }) => vault === undefined || vault === known || vault === name)) {
      const verdict = await judge(path, { vaultId: id, mayReadPrivate });
      if (verdict.closed === null) {
        if (verdict.private) {
          await onPrivate();
        }
        return { vaultId: id, path, ...looked };
      }
      why = verdict.closed;
    }
    return why.replace(/^Error: /, '');
  };
}
