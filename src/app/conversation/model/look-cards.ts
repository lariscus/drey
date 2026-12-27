import type { ChatToolEntry } from '../../../../shared/conversation';
import { blindModel, isPicturePath } from '../../../../shared/pictures';
import type { ConversationCard, ModelTurn } from '../../../../shared/plugin-api/renderer';
import { isAccessRefusal } from '../../../../shared/vault-tools';
import { LOOK_CARD, stepPath, type LookCardData } from '../host';

type Call = Extract<ChatToolEntry, { kind: 'call' }>;

const isPaper = (path: string): boolean => /\.pdf$/i.test(path) || isPicturePath(path);

/** What kept the file of this call back, by its answer; null: nothing of what the boxes say. */
export function notSent({ name, arguments: given }: Call, result: string | undefined): LookCardData | null {
  const path = stepPath(given);
  if (result === undefined || path === null || (name !== 'vault_look' && !(name === 'vault_read' && isPaper(path)))) {
    return null;
  }
  const model = name === 'vault_look' ? blindModel(result) : null;
  if (model !== null) {
    return { why: 'blind', file: path, model };
  }
  return isAccessRefusal(result) && result.includes(' is private:') ? { why: 'private', file: path } : null; // i18n-ignore: the refusal of a tool, not text on screen
}

/** One box per file the turn did not get to see, between its steps and its answer. */
export function lookCards({ id, turn }: ModelTurn): ConversationCard[] {
  const said = new Set<string>();
  return turn.tool.flatMap((entry, i): ConversationCard[] => {
    if (entry.kind !== 'call') {
      return [];
    }
    const answer = turn.tool.find((other, at) => at > i && other.kind === 'result' && other.id === entry.id);
    const data = notSent(entry, answer?.kind === 'result' ? answer.content : undefined);
    if (data === null || said.has(`${data.why} ${data.file}`)) {
      return [];
    }
    said.add(`${data.why} ${data.file}`);
    return [{ id: `${id}.l${i}`, kind: 'card', text: data.file, render: { renderer: LOOK_CARD, data } }];
  });
}
