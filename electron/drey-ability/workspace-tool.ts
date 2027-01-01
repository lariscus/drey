/** `drey_workspace`: what *New workspace…* makes, from a chat and on the owner's click. */
import path from 'node:path';
import { i18n } from '../../shared/i18n';
import type { NewWorkspaceRequest, WorkspaceFolderInfo, WorkspaceState } from '../../shared/ipc/workspace';
import type { AbilityArgs, AbilityCall, AbilityTool } from '../../shared/plugin-api';
import { isGitUrl, joinFolder, locationFor, repositoryNameOf, workspaceFolderName } from '../../shared/workspace-location';
import type { WorkspaceManager } from '../workspace';
import { notFromPrivate } from './kept-words';

export interface WorkspaceToolPorts {
  readonly workspaces: Pick<WorkspaceManager, 'state' | 'create' | 'inspectFolder' | 'checkRemote' | 'cancelCheck'>;
  /** The folders Drey knows changed. */
  readonly changed: () => Promise<void>;
}

export const workspaceThing = (id: string): string => `workspace:${id}`;

const text = (description: string): { readonly type: 'string'; readonly description: string } => ({ type: 'string', description });

/** Why nothing can be made, in a sentence for the model. */
class Hindrance extends Error {}

export function workspaceTool({ workspaces, changed }: WorkspaceToolPorts): AbilityTool {
  const plan = (args: AbilityArgs, call: Pick<AbilityCall, 'private'>): NewWorkspaceRequest => requestOf(args, call, workspaces);
  return {
    name: 'drey_workspace',
    title: i18n.t('drey_ability.workspace.title'),
    description: 'Makes a new workspace in Drey: a main folder for its notes, and with it a repository or another folder to work in.',
    parameters: {
      type: 'object',
      properties: {
        name: text('Short, as he calls the subject.'),
        folder: text('Its main folder, as a whole path. Only where he names one; without it Drey makes one where his new workspaces go. One that is there already is taken as it is.'),
        repository: text('The URL of a Git repository, which is cloned into it, or the whole path of a folder on this computer, which stays where it is.'),
        about: text('What the workspace is for, in a sentence or two. Only what he said.'),
      },
      required: ['name'],
    },
    does: 'changes',
    card: async (args, call) => {
      try {
        const { name, mainFolder, existingFolder } = plan(args, call);
        return { title: i18n.t('drey_ability.workspace.card', { name }), text: i18n.t(existingFolder === true ? 'drey_ability.workspace.taken' : 'drey_ability.workspace.made', { folder: mainFolder! }), button: i18n.t('drey_ability.workspace.button') };
      } catch (error) {
        return hindranceOf(error);
      }
    },
    run: async (args, call) => {
      const request = plan(args, call);
      for (const { url } of request.clones ?? []) {
        call.signal.addEventListener('abort', () => workspaces.cancelCheck(), { once: true });
        const found = await workspaces.checkRemote(url);
        if (!found.ok) {
          throw new Error(found.detail);
        }
      }
      call.signal.throwIfAborted();
      const made = await workspaces.create(request);
      if (!made.ok) {
        throw new Error(made.error);
      }
      await changed();
      return { text: `The workspace "${request.name}" is there, in ${request.mainFolder}.`, files: [], brief: i18n.t('drey_ability.workspace.done'), shows: [workspaceThing(made.id)] };
    },
  };
}

function hindranceOf(error: unknown): string {
  if (error instanceof Hindrance) {
    return error.message;
  }
  throw error;
}

function requestOf(args: AbilityArgs, call: Pick<AbilityCall, 'private'>, workspaces: WorkspaceToolPorts['workspaces']): NewWorkspaceRequest {
  const said = (name: string): string => (typeof args[name] === 'string' ? args[name].trim() : '');
  const [name, folder, repository, about] = [said('name'), said('folder'), said('repository'), said('about')];
  if (name === '') {
    throw new Hindrance('a workspace needs a name.');
  }
  const url = repository !== '' && !isPlainFolder(repository);
  if (url && (isNetworkPath(repository) || !isGitUrl(repository))) {
    throw new Hindrance(`"${repository}" is neither the URL of a Git repository nor the whole path of a folder on this computer.`);
  }
  if (call.private === true && (about !== '' || url)) {
    throw new Hindrance(url ? 'this chat read something private, so no address goes out from here. Call again without `repository`; he can add it in Settings, Workspace.' : notFromPrivate('about'));
  }
  const place = placeOf(workspaces, folder === '' ? locationFor(stateOf(workspaces).newWorkspacesIn, name) : folder, folder !== '');
  if (repository !== '' && !url && !workspaces.inspectFolder(repository).exists) {
    throw new Hindrance(`there is no folder ${repository}.`);
  }
  const into = workspaceFolderName(repositoryNameOf(repository));
  if (url && !workspaces.inspectFolder(joinFolder(place.mainFolder, into)).empty) {
    throw new Hindrance(`the folder ${joinFolder(place.mainFolder, into)}, into which the repository would go, is not empty.`);
  }
  return {
    name,
    ...place,
    ...(about === '' ? {} : { purpose: about }),
    ...(url ? { clones: [{ url: repository, folder: into }] } : {}),
    folders: repository !== '' && !url ? [path.resolve(repository)] : [],
    readOnlyFolders: [],
  };
}

/** The first workspace of a computer takes the place of its single folders, and with them of the chat that asked. */
function stateOf(workspaces: WorkspaceToolPorts['workspaces']): WorkspaceState {
  const state = workspaces.state();
  if (!state.enabled) {
    throw new Hindrance('his first workspace he makes himself, with File, New workspace….');
  }
  return state;
}

/** Another computer hears of every look into its shared folder, and the card looks before he presses. */
const isNetworkPath = (folder: string): boolean => /^[\\/]{2}/.test(folder);
const isPlainFolder = (folder: string): boolean => path.isAbsolute(folder) && !isNetworkPath(folder) && !/^[a-z][a-z0-9+.-]+:\/\//i.test(folder);

function placeOf(workspaces: WorkspaceToolPorts['workspaces'], wanted: string, named: boolean): { readonly mainFolder: string; readonly existingFolder?: true } {
  stateOf(workspaces);
  if (named && !isPlainFolder(wanted)) {
    throw new Hindrance(`"${wanted}" is not the whole path of a folder on this computer.`);
  }
  const mainFolder = path.resolve(wanted);
  const { exists, empty, workspace }: WorkspaceFolderInfo = workspaces.inspectFolder(mainFolder);
  if (workspace !== undefined) {
    throw new Hindrance(`the folder ${mainFolder} holds the workspace "${workspace.name}" already.`);
  }
  if (!named && !empty) {
    throw new Hindrance(`the folder ${mainFolder} is not empty. Take another name, or ask him whether that folder is to be the workspace and pass it as \`folder\`.`);
  }
  return { mainFolder, ...(exists && !empty ? { existingFolder: true as const } : {}) };
}
