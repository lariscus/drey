/**
 * The earlier turns of a chat for a message from a page outside Drey (ADR-0215): what a desk turn read of his notes and
 * of the code with Drey's own tools stays on the computer, whoever may read it there. What a plugin's tool answered goes
 * along by the marks of that answer, as at the desk.
 */
import { isPdfPath } from '../../../shared/pdf-text';
import type { ChatNoteAttachment, ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import type { ReplayAccess } from './replay-access';
import { toolSteps } from './tool-files';

/** Prompt text. */
const STAYS = 'it stays on the computer, and this message came from the phone';

const isServerCall = (entry: ChatToolEntry): boolean => entry.kind === 'call' && entry.name.startsWith('mcp__');

const ofPlugin = (entry: ChatToolEntry | undefined): boolean => entry?.kind === 'card' || (entry?.kind === 'call' && entry.done !== undefined);

const cameAway = ({ meta }: ChatNoteTurn, { path }: ChatNoteAttachment): boolean => meta.away === true && isPdfPath(path);

/** The PDFs that came with earlier messages from such a page. */
export function awayPdfs(turns: readonly ChatNoteTurn[], activeVaultId: string | null): readonly { readonly path: string; readonly vaultId: string }[] {
  return turns.flatMap((turn) => turn.attachments.filter((one) => cameAway(turn, one)).flatMap(({ path, vaultId = activeVaultId }) => (vaultId === null ? [] : [{ path, vaultId }])));
}

export function awayReplay(held: ReplayAccess, turns: readonly ChatNoteTurn[]): ReplayAccess {
  const shut = (turn: number): readonly number[] => {
    const entry = turns[turn];
    return entry === undefined ? [] : [...toolSteps(entry).filter(({ at }) => !ofPlugin(entry.tool[at])).map(({ at }) => at), ...entry.tool.flatMap((one, at) => (isServerCall(one) ? [at] : []))];
  };
  return {
    ...held,
    // Of a picture the replay sends the name alone, and the PDFs that came from there she may read again.
    closed: (turn, path) => held.closed(turn, path) ?? (turns[turn]?.attachments.some((one) => one.path === path && (one.kind === 'image' || cameAway(turns[turn], one))) === true ? null : STAYS),
    quoteClosed: (turn) => held.quoteClosed(turn) || (turns[turn]?.meta.selection !== undefined && turns[turn].meta.selection !== 'none'),
    filedOpen: () => false,
    stepsClosed: (turn) => new Set([...held.stepsClosed(turn), ...shut(turn)]),
  };
}
