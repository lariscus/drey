import type { MainPluginContext, TurnProfileRequest } from '../../../shared/plugin-api';
import { PROFILE_IPC, chosenModelOf, type ProfileAnswer } from '../shared/profiles.js';

/** What a window asks of the profile and the model it shows for a chat. */
export function handleProfile(ctx: Pick<MainPluginContext, 'appConfig' | 'ipc' | 'conversations' | 'llm'>): void {
  ctx.ipc.handle(PROFILE_IPC, async (payload): Promise<ProfileAnswer> => {
    try {
      return await ctx.conversations.withProfile(requestOf(payload), async () => {
        const { modelName } = ctx.appConfig.get().llm;
        return { capabilities: await ctx.llm.capabilities(), ...(modelName === undefined ? {} : { modelName }) };
      });
    } catch (error) {
      return { refused: error instanceof Error ? error.message : String(error) };
    }
  });
}

function requestOf(payload: unknown): TurnProfileRequest {
  const { profile, model } = (payload ?? {}) as Record<string, unknown>;
  const chosen = chosenModelOf(model);
  return { ...(typeof profile === 'string' ? { profile } : {}), ...(chosen === undefined ? {} : { model: chosen }) };
}
