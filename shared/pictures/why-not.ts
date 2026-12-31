/** Why a picture is not shown to a model. Prompt text. */
import { PICTURES_PER_ANSWER, type NoRoom } from './look-room';
import { PICTURES_AT_ONCE, type LookSession, type PictureFault, type Sight } from './types';

export const FAULTS: Readonly<Record<PictureFault, string>> = {
  'too-large': 'it is too large',
  'no-picture': 'it is damaged, protected with a password, or no picture',
  'too-hard': 'making a picture of it took too much time or memory',
  incomplete: 'a font, a table of characters or a picture on it could not be drawn',
};

export const NO_ROOM: Readonly<Record<NoRoom, string>> = {
  round: `this round already shows you ${PICTURES_AT_ONCE} pictures. Look at those first, then ask again.`,
  answer: `this answer has shown you ${PICTURES_PER_ANSWER} pictures, the most one answer may. Answer with what you have seen, name what you have not, and ask the user whether to go on.`,
};

/** Why the model of a call is shown no picture. `look` absent: the call shows none. */
export const unseenWords = (look: LookSession | undefined, sight: Sight | null): string =>
  sight?.kind === 'unknown' ? `it could not be found out whether ${look?.model ?? 'this model'} can see pictures (${sight.reason})` : `${look?.model ?? 'this model'} cannot see pictures`;
