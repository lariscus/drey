import type { FunctionRow, Functions, Look, Project, ProjectState, Unread, Wanted } from '../shared/messages';
import type { Requests } from './requests';

/** A reading that runs. */
export interface Reading {
  readonly since: number;
  readonly files: number;
  /** How long the last one took. */
  readonly took: number | null;
}

/** A planned change that is shown. */
export interface ShownChange {
  readonly text: string;
  /** The file it stands in, from the top of the project; null = it came from another plugin. */
  readonly file: string | null;
}

/** What is on screen: a picture, and the change that is shown with it. */
interface Shown {
  readonly wanted: Wanted;
  readonly change: ShownChange | null;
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
  /** The functions of the project; null until code was read. */
  functions: Functions | null = null;
  wanted: Wanted | null = null;
  /** It stays while the reader goes from picture to picture, until he closes it. */
  change: ShownChange | null = null;
  hasFailed = false;
  private readonly earlier: Shown[] = [];
  /** A commit whose reading failed or was stopped is read again only when the reader asks for it. */
  private tried: string | null = null;
  private step = 0;
  /** The commit `functions` was asked for. */
  private listed: string | null = null;
  /** The function that was shown last, for the way back to it. */
  private last: string | null = null;
  private opening: Promise<void> | null = null;

  constructor(
    private readonly requests: Requests,
    private readonly onChange: () => void,
  ) {}

  /** Out of a change leads its own button. */
  get canGoBack(): boolean {
    const before = this.earlier.at(-1);
    return before !== undefined && (this.change === null || before.change !== null);
  }

  private get rows(): readonly FunctionRow[] {
    return this.functions?.groups.flatMap(({ rows }) => rows) ?? [];
  }

  /** The function that is shown; null while something else is. */
  get row(): FunctionRow | null {
    const { wanted } = this;
    return wanted?.kind === 'function' ? (this.rows.find(({ id }) => id === wanted.id) ?? null) : null;
  }

  /** The function the list marks: the shown one, or beside the whole project the one that was shown before. */
  get markedRow(): FunctionRow | null {
    return this.wanted?.kind === 'system' ? (this.rows.find(({ id }) => id === this.last) ?? null) : this.row;
  }

  /** Somebody wrote which parts the project has. */
  get hasSystem(): boolean {
    return this.functions?.system != null;
  }

  /** The function to show when none was chosen: the last one, else the first with a picture. */
  get firstFunction(): FunctionRow | null {
    const withPicture = this.rows.filter(({ wrong }) => wrong.length === 0);
    return withPicture.find(({ id }) => id === this.last) ?? withPicture[0] ?? null;
  }

  async showFunction(): Promise<void> {
    const { firstFunction } = this;
    if (firstFunction !== null && this.row === null) {
      await this.show({ kind: 'function', id: firstFunction.id });
    }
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
        await this.turnTo(still);
      }
      this.onChange();
      await this.load();
    });
  }

  async choose(project: Project): Promise<void> {
    await this.guarded(async () => {
      await this.turnTo(project);
      await this.load();
    });
  }

  /** Shows a change of a project; what was on screen stays behind it. */
  async showChange(project: Project, text: string, file: string | null = null): Promise<void> {
    const isOther = project.root !== this.project?.root;
    if (isOther) {
      await this.turnTo(project);
    }
    if (this.wanted !== null) {
      this.earlier.push({ wanted: this.wanted, change: this.change });
    }
    [this.wanted, this.change] = [{ kind: 'change', text }, { text, file }];
    await this.guarded(() => this.draw());
    if (isOther) {
      // Not waited for: the change is on screen, and reading the code can take its time.
      void this.guarded(() => this.load());
    }
  }

  async show(wanted: Wanted): Promise<void> {
    // From one function to the next, or to the whole project, is not a way somebody goes back.
    const isTurn = [this.wanted, wanted].every((one) => one?.kind === 'function' || one?.kind === 'system');
    if (this.wanted !== null && !isTurn && JSON.stringify(this.wanted) !== JSON.stringify(wanted)) {
      this.earlier.push({ wanted: this.wanted, change: this.change });
    }
    this.wanted = wanted;
    await this.guarded(() => this.draw());
  }

  async back(): Promise<void> {
    const before = this.earlier.pop();
    [this.wanted, this.change] = [before?.wanted ?? null, before?.change ?? null];
    await this.guarded(() => this.draw());
  }

  /** Leaves the change on screen and every earlier one: what was shown before the first of them comes back, or the function it was drawn on. */
  async closeChange(): Promise<void> {
    const at = this.earlier.findIndex(({ change }) => change !== null);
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

  /** Nobody waits for the code of a project that is left. */
  private async turnTo(project: Project | null): Promise<void> {
    if (this.reading !== null) {
      await this.requests.stop();
    }
    // A picture of the other project that is still being fetched is not to land here.
    this.step += 1;
    this.project = project;
    [this.state, this.look, this.wanted, this.unread, this.tried] = [null, null, null, null, null];
    [this.functions, this.listed, this.last, this.change] = [null, null, null, null];
    this.earlier.length = 0;
    this.onChange();
  }

  /** While a reading runs no other one starts; `read` comes back here for a project that was chosen meanwhile. */
  private async load(isAsked = false): Promise<void> {
    const project = this.project;
    if (project === null) {
      return;
    }
    const state = await this.requests.state(project.root);
    if (project !== this.project) {
      return;
    }
    this.state = state;
    await this.draw();
    const isNew = state.head !== state.read?.commit && state.head !== this.tried;
    if (this.reading === null && state.hasCode && (isAsked || isNew)) {
      await this.read(project, state);
    }
  }

  private async read(project: Project, { head, files, took }: ProjectState): Promise<void> {
    this.tried = head;
    this.reading = { since: Date.now(), files, took };
    this.onChange();
    try {
      const result = await this.requests.read(project.root);
      const state = await this.requests.state(project.root);
      if (project === this.project) {
        [this.unread, this.state] = [result.read ? null : result.why, state];
      }
    } catch (error) {
      // A project that was left may be closed by now, and then nobody answers for it.
      if (project === this.project) {
        throw error;
      }
    } finally {
      this.reading = null;
    }
    await (project === this.project ? this.draw() : this.load());
  }

  /** The last picture stands until the new one is there. */
  private async draw(): Promise<void> {
    const step = (this.step += 1);
    const { project } = this;
    await this.list(project);
    if (step !== this.step) {
      return;
    }
    const { wanted } = this;
    this.last = wanted?.kind === 'function' ? wanted.id : this.last;
    const look = project === null || wanted === null ? null : await this.requests.look(project.root, wanted, this.change?.text ?? null);
    if (step === this.step) {
      if (wanted?.kind === 'change' && look?.kind === 'function') {
        // The function the change was drawn on is a function like any other from now on.
        this.wanted = { kind: 'function', id: look.picture.id };
        this.last = look.picture.id;
      }
      [this.look, this.hasFailed] = [look, false];
      this.onChange();
    }
  }

  /** Fetches the functions once for each commit that was read. With nothing else to show the first one is shown. */
  private async list(project: Project | null): Promise<void> {
    const commit = this.state?.read?.commit ?? null;
    if (project !== null && commit !== null && commit !== this.listed) {
      const functions = await this.requests.functions(project.root);
      if (project !== this.project) {
        return;
      }
      [this.functions, this.listed] = [functions, functions?.isUnknown === true ? null : commit];
    }
    const { firstFunction } = this;
    if (this.wanted === null && firstFunction !== null) {
      this.wanted = { kind: 'function', id: firstFunction.id };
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
