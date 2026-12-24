import {
  PromptLibrary,
  SHIPPED_PROMPTS,
  composeShipped,
  layerPath,
  personalPromptsDir,
  promptLayerDirs,
  type ComposedPrompt,
  type PromptLayerDirs,
  type PromptLayerFiles,
  type PromptNotice,
} from '../../../packages/workspace/src/prompts';
import type { RegisteredWorkspace } from '../../../packages/workspace/src/registered';
import type { DefaultPromptState } from '../shared/default-prompts';

export interface AssistantPromptLayersDeps {
  /** This device's *New workspaces in* (SDK 1.103); null before the first workspace. */
  readonly newWorkspacesIn: () => Promise<string | null>;
  readonly workspaces: () => Promise<readonly RegisteredWorkspace[]>;
  readonly files: PromptLayerFiles;
  /** req-847: makes the file (and its folder) when it is not there; an existing file is left as it is. */
  readonly ensure: (path: string) => Promise<void>;
  readonly log: (message: string, level?: 'info' | 'warn') => void;
}

/**
 * req-842, req-843 (ADR-0131): the Assistant's side of the prompt layers — the shipped defaults (the owner rule, the
 * senior architect profile) composed over the owner's personal layer and the active workspace's, for every call (the composer's turns and the review passes alike). A notice is
 * logged once per file and version. req-847: the same compositions as the *Default prompts* card's rows, and the
 * file a row's *Open* opens.
 */
export class AssistantPromptLayers {
  private readonly library: PromptLibrary;
  private readonly told = new Set<string>();

  constructor(private readonly deps: AssistantPromptLayersDeps) {
    this.library = new PromptLibrary(deps.files);
  }

  async composeAll(): Promise<readonly ComposedPrompt[]> {
    const composed = await composeShipped(this.library, (await this.context()).dirs);
    this.tell(composed.flatMap((entry) => entry.notices));
    return composed;
  }

  /** req-847: each shipped default as the card shows it, for the active workspace. */
  async states(): Promise<readonly DefaultPromptState[]> {
    const { dirs, workspace } = await this.context();
    const composed = await composeShipped(this.library, dirs);
    return composed.map((entry) => stateOf(entry, workspace));
  }

  /**
   * req-847: the file *Open* opens for a default — the last layer that took part, else the owner's personal layer
   * file (made, empty, when it is not there: an empty layer adds nothing). null = no layer folder yet.
   */
  async openPath(id: string): Promise<string | null> {
    const shipped = SHIPPED_PROMPTS.find((entry) => entry.id === id);
    if (shipped === undefined) {
      return null;
    }
    const { dirs } = await this.context();
    const taking = (await this.library.compose(shipped, dirs)).sources.filter((source) => source.path !== null);
    const path = taking.at(-1)?.path ?? fallbackPath(dirs, id);
    if (path !== null) {
      await this.deps.ensure(path);
    }
    return path;
  }

  private async context(): Promise<{ readonly dirs: PromptLayerDirs; readonly workspace: string | null }> {
    const personal = personalPromptsDir(await this.deps.newWorkspacesIn().catch(() => null));
    const workspaces = await this.deps.workspaces().catch(() => []);
    return { dirs: promptLayerDirs(personal, workspaces), workspace: workspaces.find((entry) => entry.active)?.name ?? null };
  }

  private tell(notices: readonly PromptNotice[]): void {
    for (const notice of notices.filter((entry) => !this.told.has(`${entry.path}@${entry.shipped}`))) {
      this.told.add(`${notice.path}@${notice.shipped}`);
      this.deps.log(`prompts: ${notice.path} replaces Drey's default "${notice.id}" version ${notice.replaced}; the default is now version ${notice.shipped}. The difference from your text to the default:\n${notice.difference}`, 'warn');
    }
  }
}

function fallbackPath(dirs: PromptLayerDirs, id: string): string | null {
  const dir = dirs.personal ?? dirs.workspace;
  return dir === null ? null : layerPath(dir, id);
}

/** Pure: a composition as a card row's state — only the replacing layer that counts can carry the changed line. */
function stateOf(entry: ComposedPrompt, workspace: string | null): DefaultPromptState {
  const shipped = SHIPPED_PROMPTS.find((candidate) => candidate.id === entry.id)!;
  const layers = entry.sources.flatMap((source) => (source.layer === 'default' ? [] : [{ layer: source.layer, mode: source.mode }]));
  const replacing = [...entry.sources].reverse().find((source) => source.mode === 'replace' && source.layer !== 'default');
  const notice = replacing === undefined ? undefined : entry.notices.find((candidate) => candidate.path === replacing.path);
  return {
    id: entry.id,
    version: shipped.version,
    shippedText: shipped.text,
    layers,
    workspace,
    changed: notice === undefined ? null : { path: notice.path, replaced: notice.replaced, text: notice.text },
  };
}
