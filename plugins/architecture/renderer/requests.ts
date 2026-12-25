import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Doubts, FoundComponent, Functions, Look, Place, PlaceRequest, Project, ProjectState, ReadingResult, Taken, Wanted } from '../shared/messages';

/** What the window asks the main side. */
export class Requests {
  constructor(private readonly api: Pick<DreyPluginApi, 'backend'>) {}

  readonly projects = (): Promise<readonly Project[]> => this.ask('projects');
  readonly take = (given: { readonly text?: unknown; readonly root?: unknown; readonly vaultId?: unknown }): Promise<Taken> => this.ask('take', given);
  readonly state = (root: string): Promise<ProjectState> => this.ask('state', { root });
  readonly read = (root: string): Promise<ReadingResult> => this.ask('read', { root });
  readonly stop = (): Promise<void> => this.ask('stop');
  /** Ends a reading and lets go of the facts in memory. */
  readonly sleep = (): Promise<void> => this.ask('sleep');
  readonly functions = (root: string): Promise<Functions | null> => this.ask('functions', { root });
  /** `change`: the text of the change that is shown with the picture. */
  readonly look = (root: string, wanted: Wanted, change: string | null): Promise<Look | null> => this.ask('look', { root, wanted, change });
  readonly place = (request: PlaceRequest): Promise<Place> => this.ask('place', request);
  readonly search = (root: string, letters: string): Promise<readonly FoundComponent[]> => this.ask('search', { root, letters });
  readonly doubts = (root: string, id: string): Promise<Doubts | null> => this.ask('doubts', { root, id });

  private ask<T>(name: string, payload?: object): Promise<T> {
    return this.api.backend.invoke(name, payload) as Promise<T>;
  }
}
