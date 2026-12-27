import { isAbortError, isSignalAborted, orCancelled } from '../../shared/abort';
import type { ChatAttachment, ChatMessage, LlmChatResult } from '../../shared/llm';
import type { Sight } from '../../shared/pictures';
import { LlmError } from '../llm';

/** A model that read the digits wrong is asked again after this long: endpoints get their eyes later. */
const ASK_AGAIN_MS = 7 * 24 * 60 * 60 * 1000;

/** Who is asked: a model at an address. */
export interface SightedModel {
  readonly provider: string;
  readonly baseUrl: string;
  readonly model: string | null;
}

/** What a model answered. */
export interface SightVerdict {
  readonly sees: boolean;
  /** When it was asked (ms). */
  readonly at: number;
}

export interface SightAsk {
  readonly signal?: AbortSignal;
  /** Runs before the request goes out; a throw refuses it (`RequestRoute.check`). */
  readonly beforeRound?: () => void;
}

export interface ModelSightDeps {
  /** One plain request to `model`, with a picture. */
  chat(messages: ChatMessage[], options: SightAsk & { readonly model?: string; readonly attachments: ChatAttachment[] }): Promise<LlmChatResult>;
  /** Whether another model may stand at the address after a restart, under the same name. */
  isLocal(asked: SightedModel): boolean;
  /** Whether the provider can send a picture at all. */
  sends(): boolean;
  /** A picture with these characters. */
  picture(text: string, signal?: AbortSignal): Promise<ChatAttachment>;
  /** What earlier runs found out, by {@link keyOf}. */
  readonly kept: { read(): Promise<Readonly<Record<string, SightVerdict>>>; write(all: Readonly<Record<string, SightVerdict>>): Promise<void> };
  /** The request cost this. */
  book(asked: SightedModel, result: LlmChatResult): Promise<void>;
  digits(): string;
  now(): number;
}

const QUESTION = 'The picture shows four digits. Answer with these four digits only. When you see no picture, answer: none.';

/** What an endpoint answers that takes no picture for this model. A refused key, a full queue or a dead line says nothing of it. */
const REFUSED = /^HTTP (?:200|400|404|415|422|500|501)\b.*(?:image|picture|vision|multi-?modal|mmproj)/is;

const keyOf = ({ provider, baseUrl, model }: SightedModel): string => [provider, baseUrl.replace(/\/+$/, ''), model ?? ''].join('|');

/**
 * Whether a model sees pictures, found out by showing it one with four digits and nothing of the owner's. It is asked
 * when the first picture is about to go to it, and the answer is kept.
 */
export class ModelSight {
  private readonly refused = new Set<string>();
  /** Asked since Drey started. */
  private readonly fresh = new Set<string>();
  private readonly asking = new Map<string, Promise<Sight>>();
  private known: Promise<Record<string, SightVerdict>> | null = null;

  constructor(private readonly deps: ModelSightDeps) {}

  async of(asked: SightedModel, ask: SightAsk = {}): Promise<Sight> {
    const key = keyOf(asked);
    if (!this.deps.sends() || this.refused.has(key)) {
      return { kind: 'blind' };
    }
    const verdict = (await this.all())[key];
    const stands = verdict !== undefined && (!this.deps.isLocal(asked) || this.fresh.has(key));
    if (stands && (verdict.sees || this.deps.now() - verdict.at < ASK_AGAIN_MS)) {
      return { kind: verdict.sees ? 'sees' : 'blind' };
    }
    return this.shared(key, asked, ask);
  }

  /** Two that ask at once share one request; one whose asker stopped it is made again for the other. */
  private async shared(key: string, asked: SightedModel, ask: SightAsk): Promise<Sight> {
    const running = this.asking.get(key);
    if (running !== undefined) {
      const sight = await orCancelled(running.catch(() => null), ask.signal);
      return sight ?? this.of(asked, ask);
    }
    const trial = this.trial(key, asked, ask).finally(() => this.asking.delete(key));
    this.asking.set(key, trial);
    return trial;
  }

  /** A wrong answer is asked again with other digits: one that sees may misread one. */
  private async trial(key: string, asked: SightedModel, ask: SightAsk): Promise<Sight> {
    let sees: boolean;
    try {
      sees = (await this.reads(asked, ask)) || (await this.reads(asked, ask));
    } catch (error) {
      if (isAbortError(error) || isSignalAborted(ask.signal)) {
        throw error;
      }
      return this.failed(key, error);
    }
    await this.keep(key, { sees, at: this.deps.now() });
    return { kind: sees ? 'sees' : 'blind' };
  }

  /** Whether the model reads four digits off a picture. */
  private async reads(asked: SightedModel, ask: SightAsk): Promise<boolean> {
    const digits = this.deps.digits();
    const attachments = [await this.deps.picture(digits, ask.signal)];
    const result = await this.deps.chat([{ role: 'user', content: QUESTION }], { ...ask, ...(asked.model === null ? {} : { model: asked.model }), attachments });
    await this.deps.book(asked, result).catch(() => undefined);
    return result.text.replace(/[\s.,-]/g, '').includes(digits);
  }

  /** A refusal counts until Drey is started again: it may have had another reason. */
  private failed(key: string, error: unknown): Sight {
    const reason = error instanceof Error ? error.message : String(error);
    if (error instanceof LlmError && error.code === 'http' && REFUSED.test(reason)) {
      this.refused.add(key);
      return { kind: 'blind' };
    }
    return { kind: 'unknown', reason: reason.replace(/\s+/g, ' ').slice(0, 160) };
  }

  private all(): Promise<Record<string, SightVerdict>> {
    this.known ??= this.deps.kept.read().then((kept) => ({ ...kept }), () => ({}));
    return this.known;
  }

  private async keep(key: string, verdict: SightVerdict): Promise<void> {
    const all = await this.all();
    all[key] = verdict;
    this.fresh.add(key);
    // Unkept, the model is asked once more after the next start.
    await this.deps.kept.write(all).catch(() => undefined);
  }
}
