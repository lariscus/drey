/** {@link createSkillDraftTool} over the plugin's context: under the turn's reader, into the folder a new skill goes to. */
import type { MainPluginContext } from '../../../shared/plugin-api';
import type { TurnAccess } from './chat-engine';
import type { ForeignTurn } from './foreign-reads';
import { hostReadJudge } from './replay-access';
import { createSkillDraftTool, type SkillDraftTool } from './skill-draft-tool.js';
import { templateJudging } from './template-judge';

/** The window opens the draft it names. */
export const SKILL_MADE_CHANNEL = 'chat:skillMade';

interface Turn {
  readonly access: TurnAccess;
  readonly mayReadPrivate: boolean;
  readonly bound: () => boolean;
  readonly foreign: ForeignTurn;
}

export function skillDraftOf(ctx: MainPluginContext, turn: Turn): SkillDraftTool | null {
  const home = ctx.skills.home();
  if (home === null) {
    return null;
  }
  const at = { vaultId: home.vaultId };
  const nameOf = async (): Promise<string> => (await ctx.vault.listAllVaults()).find((vault) => vault.id === home.vaultId)?.name ?? home.vaultId;
  return createSkillDraftTool({
    home,
    files: (under) => ctx.vault.listMarkdownFiles({ ...at, under }),
    judging: templateJudging({
      judgeRead: hostReadJudge(ctx.vault),
      access: turn.access,
      active: async () => ({ id: home.vaultId, name: await nameOf() }),
      mayReadPrivate: turn.mayReadPrivate,
      onPrivate: () => undefined,
      bound: turn.bound,
      landing: (path) => ctx.vault.landingOf?.(path, at) ?? Promise.resolve(path),
    }),
    landingRefusal: (path) => ctx.vault.landingRefusal(path, at),
    foreign: turn.foreign.sources,
    confirm: (ask, signal) => ctx.vault.confirmWrite(ask, signal),
    write: (path, content) => ctx.vault.writeAnnounced(path, content, { ...at, insideOnly: true }),
    made: async (place, foreign) => {
      await ctx.skills.noteForeign(place, foreign);
      ctx.ipc.emit(SKILL_MADE_CHANNEL, place);
    },
  });
}
