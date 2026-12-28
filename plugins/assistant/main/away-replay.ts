/**
 * The earlier turns of a chat for a message from a page outside Drey (ADR-0215): what a desk turn read of his notes and
 * of the code stays on the computer, whoever may read it there. What an ability answered goes along as far as it holds no
 * text of a file.
 */
import type { ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import type { ReplayAccess } from './replay-access';
import { toolSteps, type ToolStep } from './tool-files';

/** Prompt text. */
const STAYS = 'it stays on the computer, and this message came from the phone';

const isServerCall = (entry: ChatToolEntry): boolean => entry.kind === 'call' && entry.name.startsWith('mcp__');

/** An ability says of each file whether its answer holds the text; the words of its input that read like a path are no text. */
function holdsText(entry: ChatToolEntry | undefined, { files }: ToolStep): boolean {
  const ofAbility = entry?.kind === 'card' || (entry?.kind === 'call' && entry.done !== undefined);
  return !ofAbility || files.some(({ of }) => of === undefined);
}

export function awayReplay(held: ReplayAccess, turns: readonly ChatNoteTurn[]): ReplayAccess {
  const shut = (turn: number): readonly number[] => {
    const entry = turns[turn];
    return entry === undefined ? [] : [...toolSteps(entry).filter((step) => holdsText(entry.tool[step.at], step)).map(({ at }) => at), ...entry.tool.flatMap((one, at) => (isServerCall(one) ? [at] : []))];
  };
  return {
    ...held,
    closed: (turn, path) => held.closed(turn, path) ?? STAYS,
    quoteClosed: (turn) => held.quoteClosed(turn) || (turns[turn]?.meta.selection !== undefined && turns[turn].meta.selection !== 'none'),
    filedOpen: () => false,
    stepsClosed: (turn) => new Set([...held.stepsClosed(turn), ...shut(turn)]),
  };
}
