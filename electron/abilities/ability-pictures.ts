/**
 * The picture of an ability's answer on its way to the model (ADR-0228): drawn anew like every picture a model is shown
 * (ADR-0186), counted with the others of the answer, and only for a model that sees.
 */
import type { ChatAttachment } from '../../shared/llm';
import { FAULTS, lookedLine, NO_ROOM, unseenWords, type LookSession, type PictureMaker } from '../../shared/pictures';
import type { AbilityDone, AbilityPicture } from '../../shared/plugin-api';
import { PICTURE_NOT_SHOWN } from '../../shared/web-picture-tool';

export interface AbilityPictures {
  /** Absent: this Drey draws none. */
  readonly pictures?: Pick<PictureMaker, 'picture'>;
}

/** `text` stands below the answer; `at` is there when the model was shown it. */
export interface ShownPicture {
  readonly text: string;
  readonly pictures?: readonly ChatAttachment[];
  readonly at?: NonNullable<AbilityDone['picture']>;
}

/** The host of the address of a picture that lies in no file. */
const NO_FILE = 'ability';

const nameOf = (name: string): string => name.replace(/[\][\n\r]/g, ' ').trim() || 'Picture';

export async function shownPicture({ pictures: maker }: AbilityPictures, { bytes, name, file }: AbilityPicture, look: LookSession | undefined, signal: AbortSignal): Promise<ShownPicture> {
  const sight = maker === undefined || look === undefined ? null : await look.sight(signal);
  if (maker === undefined || look === undefined || sight?.kind !== 'sees') {
    return { text: `${PICTURE_NOT_SHOWN}${look === undefined ? 'no picture goes along with the answer of this call' : unseenWords(look, sight)}.` };
  }
  const taken = look.room.take(1);
  if (typeof taken === 'string') {
    return { text: `${PICTURE_NOT_SHOWN}${NO_ROOM[taken]}` };
  }
  let shown = false;
  try {
    const made = await maker.picture(async () => bytes, signal);
    if (made.kind === 'failed') {
      return { text: `${PICTURE_NOT_SHOWN}${FAULTS[made.fault]}.` };
    }
    shown = true;
    const { attachment, width, height, hash } = made.picture;
    const at = { vaultId: file?.vaultId ?? NO_FILE, path: file?.path ?? nameOf(name), hash };
    return {
      text: `The picture is shown to you after the answers of this round, at ${width} x ${height} pixels, in this turn only.\n${lookedLine({ vaultId: at.vaultId, path: at.path, hashes: [hash] })}`,
      pictures: [attachment],
      at,
    };
  } finally {
    look.room.giveBack(shown ? 0 : 1);
  }
}
