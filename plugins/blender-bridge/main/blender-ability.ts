/**
 * What Pia can do in Blender, in every chat (ADR-0228): the tools of `shared/tools.ts` as an ability, run by the one tool
 * runner. Drey judges what an answer holds; here it is said what that is, and an open scene that holds something
 * *Private* is shown to no model that may not read it.
 */
import type { AbilityAnswer, AbilityArgs, AbilityCall, AbilityFile, AbilityRequest, AbilityText, AbilityThing, AbilityTool, PluginAbility } from '../../../shared/plugin-api';
import { BLENDER_GUIDE, projectText } from '../shared/guide';
import { DEFAULT_PROJECT, PROJECT_FILE_PATH } from '../shared/project-file';
import { sceneId, sceneNameOf, sceneOfId, sceneTitle } from '../shared/scene-thing';
import { BLENDER_TOOLS, TOOL } from '../shared/tools';
import type strings from '../strings.en.json';
import type { BlenderService } from './blender-service';
import type { BlenderPicture } from './image-store';
import type { ProjectContext, SceneVerdict } from './project-context';
import type { ToolCaller, ToolRunner } from './tool-runner';

type StringKey = keyof typeof strings;
type ToolName = (typeof TOOL)[keyof typeof TOOL];

export const ABILITY_ID = 'blender-bridge';

export interface BlenderAbilityDeps {
  readonly runner: Pick<ToolRunner, 'run'>;
  readonly blender: Pick<BlenderService, 'instance' | 'sceneInfo'>;
  readonly project: Pick<ProjectContext, 'refresh' | 'projectFor' | 'judgeScene' | 'vaultId'>;
  readonly text: (key: StringKey) => string;
  /** Shows the Blender panel in that window. */
  readonly openPanel: (windowId: number) => void;
}

/** The refusal of a model that may not read *Private* folders while the open scene holds something of one. */
export const SCENE_CLOSED =
  'Error: something from a folder on the Private list is in this Blender, and the model of this chat may not read private folders. Nothing was done. Tell the user: a chat with a model allowed to read them can go on, or he restarts Blender with another file.';
const NO_FOLDER = 'Error: this chat does not reach the folder of the project, so nothing is read from it or saved there.';
const NOTES_AT_HOME = 'The project\'s own rules and notes stay on his computer: this message came from outside Drey.';

const TITLES: Readonly<Record<ToolName, StringKey>> = {
  [TOOL.sceneInfo]: 'blender_bridge.step.scene',
  [TOOL.look]: 'blender_bridge.step.look',
  [TOOL.propsGet]: 'blender_bridge.step.props',
  [TOOL.setProp]: 'blender_bridge.step.set_prop',
  [TOOL.renderProof]: 'blender_bridge.step.proof',
  [TOOL.renderUserView]: 'blender_bridge.step.user_view',
  [TOOL.runScript]: 'blender_bridge.step.script',
  [TOOL.import]: 'blender_bridge.step.import',
  [TOOL.execute]: 'blender_bridge.step.execute',
};
const READS: ReadonlySet<string> = new Set([TOOL.sceneInfo, TOOL.look, TOOL.propsGet]);
/** They read a file of the project's folder, or save one there. */
const USES_FOLDER: ReadonlySet<string> = new Set([TOOL.runScript, TOOL.import, TOOL.renderProof, TOOL.renderUserView]);
const PICTURE_NAMES: Readonly<Record<BlenderPicture['source'], StringKey>> = {
  viewport: 'blender_bridge.picture.name.viewport',
  render: 'blender_bridge.picture.name.render',
  'user-view': 'blender_bridge.picture.name.user_view',
};

/** What of the call the owner reads at the end of its row. */
function briefOf(name: string, args: AbilityArgs): string | null {
  return name === TOOL.setProp ? `${String(args['name'])} = ${String(args['value'])}` : name === TOOL.runScript || name === TOOL.import ? String(args['path']) : null;
}

const failed = (text: string): AbilityAnswer => ({ text, files: [], isError: true });

/** What one call brought into the chat beside its text. */
interface Brought {
  private: boolean;
  foreign: readonly string[];
  picture: BlenderPicture | null;
}

export class BlenderAbility {
  constructor(private readonly deps: BlenderAbilityDeps) {}

  ability(name: string): PluginAbility {
    const { text, openPanel } = this.deps;
    return {
      id: ABILITY_ID,
      name,
      guide: { id: 'blender', when: 'he wants to see, change or render the 3D scene open in Blender, such as a model of his flat', text: () => BLENDER_GUIDE },
      tools: BLENDER_TOOLS.map(
        ({ name: tool, description, parameters }): AbilityTool => ({
          name: tool,
          title: text(TITLES[tool as ToolName]),
          description,
          parameters,
          ...(READS.has(tool) ? { does: 'reads' } : { does: 'changes', asksItself: true }),
          run: (args, call) => this.run(tool, args, call),
        }),
      ),
      things: {
        read: async (id): Promise<AbilityThing | null> => {
          const scene = sceneOfId(id);
          return scene === null ? null : { title: sceneTitle(scene) };
        },
        open: (_id, windowId) => openPanel(windowId),
        tell: (id, request) => this.tell(id, request),
      },
    };
  }

  private async run(name: string, args: AbilityArgs, call: AbilityCall): Promise<AbilityAnswer> {
    const { project, runner } = this.deps;
    await project.refresh();
    if (USES_FOLDER.has(name) && !this.reachesFolder(call)) {
      return failed(NO_FOLDER);
    }
    const scene = await this.scene(call);
    if (scene.closed) {
      return failed(SCENE_CLOSED);
    }
    const own = this.reachesFolder(call) ? (await project.projectFor(call.mayReadPrivate)).project : DEFAULT_PROJECT;
    const brought: Brought = { private: scene.private, foreign: [], picture: null };
    const caller: ToolCaller = {
      bound: call.private === true || scene.private,
      mayReadPrivate: call.mayReadPrivate,
      project: own,
      foreign: call.foreign,
      signal: call.signal,
      current: () => !call.signal.aborted,
      readPrivate: () => void (brought.private = true),
      readForeign: (sources) => void (brought.foreign = [...brought.foreign, ...sources]),
      shown: (picture) => void (brought.picture = picture),
    };
    const text = await runner.run(name, args, caller);
    if (text.startsWith('Error:')) {
      return { ...failed(text), files: scene.files, ...marksOf(brought) };
    }
    // The owner may have put a private file into the scene while the call ran.
    const after = await this.scene(call);
    if (after.closed) {
      return failed(SCENE_CLOSED);
    }
    const about = name === TOOL.sceneInfo ? await this.projectPart(call) : { text: '', files: [] };
    const brief = briefOf(name, args);
    return {
      text: `${text}${about.text}`,
      files: [...after.files, ...about.files],
      ...marksOf({ ...brought, private: brought.private || after.private }),
      ...(brief === null ? {} : { brief }),
      ...(brought.picture === null ? {} : { picture: this.pictureOf(brought.picture) }),
    };
  }

  /** What the model should know of the scene its chat belongs to, or of the one that is open instead. */
  private async tell(id: string, request: AbilityRequest): Promise<AbilityText> {
    await this.deps.project.refresh();
    const scene = await this.scene(request).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    if (typeof scene === 'string') {
      return { text: scene, files: [] };
    }
    if (scene.closed) {
      // Drey holds it back by the same marks, and the name of the scene with it.
      return { text: SCENE_CLOSED, files: scene.files, ...(scene.private ? { private: true } : {}) };
    }
    const info = await this.deps.blender.sceneInfo();
    const open = sceneId(sceneNameOf(info));
    const about = await this.projectPart(request);
    return { text: `${open === id ? 'It is open in Blender.' : `Another scene is open in Blender now: ${JSON.stringify(open)}.`} Read the guide \`blender\` before you work in it.\n${JSON.stringify(info)}${about.text}`, files: [...scene.files, ...about.files], ...(scene.private ? { private: true } : {}) };
  }

  /** What the open scene holds, for this reader. Rejects with the reason while no Blender answers. */
  private async scene({ mayReadPrivate }: Pick<AbilityRequest, 'mayReadPrivate'>): Promise<SceneVerdict> {
    const { file, private: holds } = await this.deps.blender.instance();
    const verdict = await this.deps.project.judgeScene(file, mayReadPrivate);
    return { ...verdict, closed: verdict.closed || (holds && !mayReadPrivate), private: verdict.private || holds };
  }

  /** The rules and notes of the project, which Drey judges by the file they stand in. */
  private async projectPart(request: AbilityRequest): Promise<{ readonly text: string; readonly files: readonly AbilityFile[] }> {
    const { project } = this.deps;
    if (request.away === true) {
      return { text: `\n\n${NOTES_AT_HOME}`, files: [] };
    }
    const { vaultId } = project;
    const own = this.reachesFolder(request) ? await project.projectFor(request.mayReadPrivate) : { project: DEFAULT_PROJECT, closed: true };
    return { text: `\n\n${projectText(own.project, own.closed)}`, files: vaultId === null || own.project === DEFAULT_PROJECT ? [] : [{ vaultId, path: PROJECT_FILE_PATH }] };
  }

  private reachesFolder({ vaultIds }: Pick<AbilityRequest, 'vaultIds'>): boolean {
    const { vaultId } = this.deps.project;
    return vaultId !== null && vaultIds.includes(vaultId);
  }

  private pictureOf({ bytes, source, path }: BlenderPicture): NonNullable<AbilityAnswer['picture']> {
    const { vaultId } = this.deps.project;
    return { bytes, name: this.deps.text(PICTURE_NAMES[source]), ...(path === null || vaultId === null ? {} : { file: { vaultId, path } }) };
  }
}

const marksOf = ({ private: isPrivate, foreign }: { readonly private: boolean; readonly foreign: readonly string[] }): Pick<AbilityText, 'private' | 'foreign'> => ({
  ...(isPrivate ? { private: true as const } : {}),
  ...(foreign.length === 0 ? {} : { foreign }),
});
