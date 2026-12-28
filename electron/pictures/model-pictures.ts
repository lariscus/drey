import { randomInt } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SpendReport } from '../../shared/budget';
import { isPluginProvider, type ActiveLlm } from '../../shared/config/plugin-model';
import { isLocalEndpoint } from '../../shared/config/local-endpoint';
import { turnCostOf, type ChatAttachment, type LlmChatResult } from '../../shared/llm';
import { PICTURE_MAX_BYTES, type PictureMaker, type Sight } from '../../shared/pictures';
import { modelOfCall, type LlmClient } from '../llm';
import { atomicWriteFile } from '../safe-file';
import { deskWindows } from './desk-window';
import { LookedPictures } from './looked-pictures';
import { ModelSight, type SightAsk, type SightedModel, type SightVerdict } from './model-sight';
import { PictureDesk } from './picture-desk';

export interface ModelPicturesDeps {
  /** Where the page of the desk lies. */
  readonly page: string;
  /** Where what is known of the models is kept. */
  readonly sightFile: string;
  readonly llm: Pick<LlmClient, 'chat' | 'capabilities'>;
  /** The connection as Settings hold it now. */
  readonly connection: () => ActiveLlm;
  readonly spend: (report: SpendReport) => Promise<void>;
  readonly readBytes: (file: string, vaultId: string, maxBytes: number) => Promise<Uint8Array | null>;
}

/** What a plugin's call needs of the pictures; `model`: the one the call names, absent: that of the connection. */
export interface PicturesForCalls {
  modelName(model: string | undefined): string;
  sight(model: string | undefined, ask: SightAsk): Promise<Sight>;
  readonly maker: PictureMaker;
}

/** Everything about pictures on their way to a model: they are made here, and here it is known who sees them. */
export class ModelPictures implements PicturesForCalls {
  readonly maker: LookedPictures;
  private readonly sightOf: ModelSight;

  constructor(private readonly deps: ModelPicturesDeps) {
    const desk = new PictureDesk(deskWindows(deps.page));
    this.maker = new LookedPictures(desk, (file) => deps.readBytes(file.path, file.vaultId, PICTURE_MAX_BYTES));
    this.sightOf = new ModelSight({
      chat: (messages, options) => deps.llm.chat(messages, options),
      isLocal: ({ provider, baseUrl, model }) => isLocalEndpoint(provider, baseUrl, model),
      sends: () => deps.llm.capabilities().imageAttachments,
      picture: (text, signal): Promise<ChatAttachment> => desk.words(text, signal),
      kept: {
        read: async () => verdictsOf(JSON.parse(await fs.readFile(deps.sightFile, 'utf8'))),
        write: (all) => atomicWriteFile(deps.sightFile, JSON.stringify(all, null, 2)),
      },
      book: (asked, result) => this.book(asked, result),
      digits: () => String(randomInt(1000, 10_000)),
      now: () => Date.now(),
    });
  }

  modelName(model: string | undefined): string {
    const { provider, model: configured, modelName } = this.deps.connection();
    return modelOfCall(model, modelName ?? configured) ?? provider;
  }

  sight(model: string | undefined, ask: SightAsk): Promise<Sight> {
    const { provider, baseUrl, model: configured } = this.deps.connection();
    if (isPluginProvider(provider)) {
      // Its plugin says what the model sees; asking it would start a program for four digits.
      return Promise.resolve({ kind: this.deps.llm.capabilities().imageAttachments ? 'sees' : 'blind' });
    }
    return this.sightOf.of({ provider, baseUrl, model: modelOfCall(model, configured) }, ask);
  }

  /** The question's cost on the connection's key, as a title's is booked. */
  private async book({ provider, baseUrl, model }: SightedModel, { usage }: LlmChatResult): Promise<void> {
    if (usage === undefined || isLocalEndpoint(provider, baseUrl, model)) {
      return;
    }
    const { inputTokens: input = 0, outputTokens: output = 0, cacheReadTokens: cacheRead = 0, cacheCreationTokens: cacheWrite = 0 } = usage;
    const costUsd = turnCostOf(model, { input, output, cacheRead, cacheWrite });
    if (costUsd !== null && costUsd > 0) {
      const at = new Date().toISOString();
      await this.deps.spend({ key: null, ref: `sight:${model ?? provider}:${at}`, at, costUsd });
    }
  }
}

/** The kept answers that have the form of one; a file somebody changed is no reason to fail. */
function verdictsOf(raw: unknown): Record<string, SightVerdict> {
  const entries = raw !== null && typeof raw === 'object' ? Object.entries(raw as Record<string, Partial<SightVerdict> | null>) : [];
  return Object.fromEntries(entries.flatMap(([key, one]) => (typeof one?.sees === 'boolean' && typeof one.at === 'number' ? [[key, { sees: one.sees, at: one.at }]] : [])));
}

export const sightFileIn = (userData: string): string => path.join(userData, 'model-sight.json');
