/**
 * One call of an ability's tool, from the plugin's work to a text the model may read (ADR-0204), and the card of a call
 * that waits. Who may call it is decided before (`ability-rule.ts`).
 */
import type { AbilityAnswer, AbilityArgs, AbilityAsk, AbilityCall, AbilityCard, AbilityDone, AbilityTool } from '../../shared/plugin-api';
import { untrustedResult, type ChatAttachment, type ToolSpec } from '../../shared/llm';
import type { LookSession } from '../../shared/pictures';
import { raceSignal } from '../../shared/vault-tools';
import { shownPicture, type AbilityPictures } from './ability-pictures';
import type { RegisteredAbility } from './ability-registry';
import type { CallNature } from './ability-rule';
import { judgedText, type JudgedText, type TextJudge, type UnjudgedText } from './judged-text';

export interface OwnedTool {
  readonly owner: RegisteredAbility;
  readonly tool: AbilityTool;
}

export const specOf = ({ name, description, parameters }: AbilityTool): ToolSpec => ({ name, description, parameters });

/** The plugin was switched off while the call ran. */
export class AbilityGone extends Error {}

export interface Answered {
  readonly judged: JudgedText;
  readonly failed: boolean;
  readonly done: AbilityDone;
  /** What the model is shown with the text. */
  readonly pictures?: readonly ChatAttachment[];
}

export type RunPorts = TextJudge & AbilityPictures;

/** Everything of a call but its signal, which ends with the ability too. */
export type CallFacts = Omit<AbilityCall, 'signal'>;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * `work` with a signal that ends with the ability; rejects with {@link AbilityGone} then, and as an abort at `cut`, whether
 * the plugin listens or not. `stop` alone only tells the plugin: what it did all the same is waited for.
 */
async function whileThere<T>(owner: RegisteredAbility, stop: AbortSignal, work: (signal: AbortSignal) => Promise<T>, cut = stop): Promise<T> {
  if (owner.gone.aborted) {
    throw new AbilityGone();
  }
  stop.throwIfAborted();
  const signal = AbortSignal.any([stop, cut, owner.gone]);
  try {
    return await raceSignal(new Promise<T>((resolve) => resolve(work(signal))), AbortSignal.any([cut, owner.gone]));
  } catch (error) {
    if (owner.gone.aborted && !stop.aborted) {
      throw new AbilityGone();
    }
    throw error;
  }
}

/** Runs the tool. Rejects when it was stopped or its plugin went; a throw of the plugin's is an answer that failed. */
export async function runAbility(deps: RunPorts, { owner, tool }: OwnedTool, args: AbilityArgs, { facts, stop, cut, nature, look }: { readonly facts: CallFacts; readonly stop: AbortSignal; readonly cut?: AbortSignal; readonly nature: CallNature; readonly look?: LookSession }): Promise<Answered> {
  const answer = await whileThere(owner, stop, (signal) => tool.run(args, { ...facts, signal }), cut).catch((error: unknown): UnjudgedText & Pick<AbilityAnswer, 'isError'> => {
    if (stop.aborted || error instanceof AbilityGone) {
      throw error;
    }
    return { text: messageOf(error), isError: true };
  });
  const said: UnjudgedText & Partial<AbilityAnswer> = typeof answer === 'string' ? { text: answer, files: [] } : withPictureFile({ ...answer, text: String(answer.text) });
  const foreign = said.foreign ?? (nature.outside === 'world' ? [owner.ability.name] : []);
  const judged = await judgedText(deps, { ...said, foreign }, facts.mayReadPrivate);
  const failed = said.isError === true;
  const shown = judged.closed ? {} : { ...(said.brief === undefined ? {} : { brief: said.brief }), ...(said.shows === undefined ? {} : { shows: said.shows }), ...(said.reports === undefined || failed ? {} : { reports: said.reports }) };
  const picture = said.picture === undefined || judged.closed ? null : await shownPicture(deps, said.picture, look, stop);
  return {
    judged: { ...judged, text: `${forModel(judged, failed)}${picture === null ? '' : `\n${picture.text}`}` },
    failed: failed || judged.closed,
    ...(picture?.pictures === undefined ? {} : { pictures: picture.pictures }),
    done: { ability: owner.ability.id, title: (judged.closed ? '' : (said.title?.trim() ?? '')) || tool.title, files: judged.files, ...shown, ...(picture?.at === undefined ? {} : { picture: picture.at }) },
  };
}

/** The file of the picture is judged with those of the text, also where the plugin named it only once. */
function withPictureFile(said: UnjudgedText & Partial<AbilityAnswer>): UnjudgedText & Partial<AbilityAnswer> {
  const file = said.picture?.file;
  return file === undefined ? said : { ...said, files: [...(Array.isArray(said.files) ? said.files : []), { vaultId: file.vaultId, path: file.path }] };
}

/** A failure begins as every tool's does; text from others stands in a block that says so. */
function forModel({ text, closed, foreign }: JudgedText, failed: boolean): string {
  if (closed) {
    return text;
  }
  const marked = foreign.length === 0 ? text : untrustedResult('others', foreign.join(', '), text);
  return failed && !marked.startsWith('Error:') ? `Error: ${marked}` : marked;
}

/** The card of a call, or in its place the plugin's word that it cannot be made. */
export type Carded = { readonly ask: AbilityAsk; readonly marks: JudgedText } | { readonly said: string; readonly marks: JudgedText };

/** The card as the plugin words it now. What it says is judged like any text of the plugin's, for the chat keeps it. */
export async function cardOf(deps: TextJudge, { owner, tool }: OwnedTool, args: AbilityArgs, { facts, stop, nature }: { readonly facts: CallFacts; readonly stop: AbortSignal; readonly nature: CallNature }): Promise<Carded> {
  const { card } = tool;
  const made: AbilityCard | string | null =
    card === undefined
      ? null
      : await whileThere(owner, stop, (signal) => card.call(tool, args, { ...facts, signal })).catch((error: unknown) => {
          if (stop.aborted || error instanceof AbilityGone) {
            throw error;
          }
          return messageOf(error);
        });
  const words = made === null ? '' : typeof made === 'string' ? made : [made.title, made.text ?? '', made.button].join('\n');
  const marks = await judgedText(deps, { text: words }, facts.mayReadPrivate);
  if (marks.closed || typeof made === 'string') {
    return { said: marks.text, marks };
  }
  return {
    ask: {
      id: facts.id,
      ability: owner.ability.id,
      source: owner.ability.name,
      tool: tool.name,
      args,
      title: made?.title ?? tool.title,
      ...(made?.text === undefined ? {} : { text: made.text }),
      ...(made === null ? {} : { button: made.button }),
      does: nature.does,
      ...(nature.outside === null ? {} : { outside: nature.outside }),
      workspaceId: facts.workspaceId,
      foreign: facts.foreign,
    },
    marks,
  };
}
