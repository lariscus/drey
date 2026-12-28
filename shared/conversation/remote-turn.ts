/**
 * The rule of a remote turn (D-253, ADR-0215), in one place: a turn from a page outside Drey reads
 * no vault. Main alone marks a turn remote — a main-side relay (`ConversationTurns.runRemote`); a turn a window sends
 * is a desk turn whatever it carries (`deskTurn`, at the IPC boundary and in the renderer's turn service). Every
 * responder reads its turn through {@link scopedTurn}, so what a remote turn may carry is decided here and nowhere else.
 */
import { isVaultContent } from './attachments';
import type { TurnRequest } from './responder';

/**
 * The turn as its responder may read it. A desk turn is as it came. A remote turn keeps its words and which of them are
 * the owner's own, its conversation, its model, the web and the images the client sent itself; it loses the reference gathered from the vault (`blocks`,
 * `context`, among them a responder's own blocks), the note (`note`), the turn's vaults (no vault)
 * and every vault attachment.
 */
export function scopedTurn(turn: TurnRequest): TurnRequest {
  if (turn.remote !== true) {
    return turn;
  }
  const images = (turn.attachments ?? []).filter((attachment) => !isVaultContent(attachment));
  return {
    turnId: turn.turnId,
    conversation: turn.conversation,
    text: turn.text,
    ...(turn.typed !== undefined ? { typed: turn.typed } : {}),
    ...(turn.model !== undefined ? { model: turn.model } : {}),
    vaults: [],
    web: turn.web === true,
    ...(images.length > 0 ? { attachments: images } : {}),
    remote: true,
  };
}

/** A turn a window sent: never remote, whatever it says (main owns the mark). */
export function deskTurn(turn: TurnRequest): TurnRequest {
  if (turn.remote === undefined) {
    return turn;
  }
  const { remote: _remote, ...desk } = turn;
  return desk;
}

/** A turn a main-side relay passes on from the phone or Mission Control: marked, then reduced. */
export function remoteTurn(turn: TurnRequest): TurnRequest {
  return scopedTurn({ ...turn, remote: true });
}
