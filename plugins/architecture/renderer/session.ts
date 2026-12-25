import type { Look, Project, ProjectState, Unread, Wanted } from '../shared/messages';
import type { Requests } from './requests';

/** A reading that runs. */
export interface Reading {
  readonly since: number;
  readonly files: number;
  /** How long the last one took. */
  readonly took: number | null;
}

/** What the view shows and what runs for it; draws nothing. `onChange` is called after each step. */
export class Session {
  projects: readonly Project[] | null = null;
  project: Project | null = null;
  state: ProjectState | null = null;
  reading: Reading | null = null;
  /** Why the last reading brought nothing. */
  unread: Unread | null = null;
  look: Look | null = null;
  wanted: Wanted | null = null;
  hasFailed = false;
  private readonly earlier: Wanted[] = [];
  /** A commit whose reading failed or was stopped is read again only when the reader asks for it. */
  private tried: string | null = null;
  private step = 0;
  private opening: Promise<void> | null = null;

  constructor(
    private readonly requests: Requests,
    private readonly onChange: () => void,
  ) {}

  get canGoBack(): boolean {
    return this.earlier.length > 0;
  }

  /** The view came on screen: the code of a commit nobody read yet is read now. Being told twice of it counts once. */
  open(): Promise<void> {
    this.opening ??= this.enterFirst().finally(() => (this.opening = null));
    return this.opening;
  }

  private async enterFirst(): Promise<void> {
    await this.guarded(async () => {
      this.projects = await this.requests.projects();
      const still = this.projects.find(({ root }) => root === this.project?.root) ?? this.projects[0] ?? null;
      if (still?.root !== this.project?.root) {
        this.enter(still);
      }
      this.onChange();
      await this.load();
    });
  }

  async choose(project: Project): Promise<void> {
    this.enter(project);
    await this.guarded(() => this.load());
  }

  /** Shows a change of a project; what was on screen stays behind it. */
  async showChange(project: Project, text: string): Promise<void> {
    if (project.root !== this.project?.root) {
      await this.requests.stop();
      this.enter(project);
    }
    await this.show({ kind: 'change', text });
  }

  async show(wanted: Wanted): Promise<void> {
    if (this.wanted !== null && JSON.stringify(this.wanted) !== JSON.stringify(wanted)) {
      this.earlier.push(this.wanted);
    }
    this.wanted = wanted;
    await this.guarded(() => this.draw());
  }

  async back(): Promise<void> {
    this.wanted = this.earlier.pop() ?? null;
    await this.guarded(() => this.draw());
  }

  /** Leaves the change on screen and every earlier one: what was shown before the first of them comes back. */
  async closeChange(): Promise<void> {
    const at = this.earlier.findIndex(({ kind }) => kind === 'change');
    this.earlier.length = at === -1 ? this.earlier.length : at;
    await this.back();
  }

  async refresh(): Promise<void> {
    this.tried = null;
    await this.guarded(() => this.load(true));
  }

  stop(): void {
    void this.requests.stop();
  }

  private enter(project: Project | null): void {
    this.project = project;
    [this.state, this.look, this.wanted, this.unread, this.tried] = [null, null, null, null, null];
    this.earlier.length = 0;
    this.onChange();
  }

  private async load(isAsked = false): Promise<void> {
    const project = this.project;
    if (project === null || this.reading !== null) {
      return;
    }
    const state = await this.requests.state(project.root);
    if (project !== this.project) {
      return;
    }
    this.state = state;
    await this.draw();
    const isNew = state.head !== state.read?.commit && state.head !== this.tried;
    if (state.hasCode && (isAsked || isNew)) {
      await this.read(project, state);
    }
  }

  private async read(project: Project, { head, files, took }: ProjectState): Promise<void> {
    this.tried = head;
    this.reading = { since: Date.now(), files, took };
    this.onChange();
    try {
      const result = await this.requests.read(project.root);
      if (project !== this.project) {
        return;
      }
      this.unread = result.read ? null : result.why;
      this.state = await this.requests.state(project.root);
    } finally {
      this.reading = null;
    }
    await this.draw();
  }

  /** The last picture stands until the new one is there. */
  private async draw(): Promise<void> {
    const step = (this.step += 1);
    const { project, wanted } = this;
    const look = project === null || wanted === null ? null : await this.requests.look(project.root, wanted);
    if (step === this.step) {
      [this.look, this.hasFailed] = [look, false];
      this.onChange();
    }
  }

  private async guarded(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      console.error('[architecture]', error);
      this.hasFailed = true;
      this.onChange();
    }
  }
}
