import type { DreyPluginApi, ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import type { Place } from '../shared/functions/function-picture';
import type { Look, Project, Sought } from '../shared/messages';
import { Bar } from './bar';
import { Beside } from './beside';
import { ComponentView } from './component-view';
import { Details } from './details';
import { el } from './dom';
import { emptyStage } from './empty-stage';
import { Find } from './find';
import { FunctionView } from './functions/function-view';
import { OpenCode } from './open-code';
import { PagePanel } from './page-panel';
import { Report } from './report';
import type { Requests } from './requests';
import { Session, type ShownChange } from './session';
import { Side } from './side';
import { SystemView } from './system/system-view';
import { Tools } from './tools';

/** Below this width the panel stands under the picture. */
const NARROW = 1000;
/** Below this width the left side folds by itself, so that the picture keeps its place beside the panel. */
const TIGHT = 1240;

/** The whole view: where one is, what the project does, the picture, and beside it the way or what was clicked; with a change its report above and its page beside. */
export class ArchitectureView {
  readonly element: HTMLElement;
  private readonly session: Session;
  private readonly bar: Bar;
  private readonly side: Side;
  private readonly tools: Tools;
  private readonly find: Find;
  private readonly report: Report;
  private readonly beside: Beside;
  private readonly functions: FunctionView;
  private readonly system: SystemView;
  private readonly components: ComponentView;
  private readonly stage = el('div', 'architecture-stage');
  private readonly wayPanel = el('div', 'function-panel');
  private readonly detailsPanel = el('div', 'architecture-details');
  /** A name of the report that was clicked, for as long as the same thing is picked: more than the pick says. */
  private named: { readonly pick: string; readonly sought: Sought } | null = null;
  private width = 0;
  private drawn: Look['kind'] | null = null;

  /** `onChangeClosed` is told when the reader closes a change. */
  constructor(
    private readonly api: DreyPluginApi,
    requests: Requests,
    onChangeClosed: () => void,
  ) {
    const session = new Session(requests, () => this.draw());
    this.session = session;
    const code = new OpenCode(api);
    const open = (place: Place): void => void code.open(session.project, place);
    const closed = (file: string): string | null => code.closed(session.project, file);
    const showComponent = (id: string): void => {
      this.find.clear();
      void session.show({ kind: 'component', id });
    };
    // Whoever picks a function wants its picture and its way, not what he looked at in it before.
    const showFunction = (id: string, name: string | null = null): void => {
      this.functions.change({ inside: null, chosen: null });
      void session.show({ kind: 'function', id }).then(() => (name === null ? undefined : this.functions.change({ inside: null, chosen: { kind: 'block', name } })));
    };
    const isEdited = (file: string): boolean => session.state?.read?.edited?.includes(file) === true;
    this.bar = new Bar(api, session, { openPage: (file) => open({ file, line: 1 }), closed, inside: () => this.functions.shown?.inside ?? null });
    this.find = new Find(api, { search: (letters) => (session.project === null ? Promise.resolve([]) : requests.search(session.project.root, letters)), show: showComponent });
    this.side = new Side(api, session, this.find, () => this.draw(), showFunction, { open: (file) => open({ file, line: 1 }), closed });
    this.functions = new FunctionView(api, this.stage, this.wayPanel, { open, closed, showComponent, isEdited, onChange: () => this.draw() });
    this.system = new SystemView(this.stage, this.wayPanel, { api, open, closed, isEdited, showFunction }, () => this.draw());
    this.tools = new Tools(api, session, this.functions);
    const details = new Details(api, this.detailsPanel, {
      show: showComponent,
      doubts: (id) => (session.project === null ? Promise.resolve(null) : requests.doubts(session.project.root, id).catch(() => null)),
    });
    this.components = new ComponentView(api, this.stage, details, () => this.draw());
    this.report = new Report(api, {
      onShowPlace: (names) => this.goTo(names),
      onOpenFile: (file, name) => open({ file, line: session.look?.change?.lines[`${file}::${name}`] ?? 1 }),
      onShowFunction: (id) => showFunction(id),
      onShowLine: (line) => open({ file: session.change?.file ?? '', line }),
      close: () => void session.closeChange().then(onChangeClosed),
    });
    const page = new PagePanel(api, (request) => (session.project === null ? Promise.resolve(null) : requests.place({ root: session.project.root, ...request })));
    this.beside = new Beside(api, page, () => this.draw());
    const panel = el('aside', 'architecture-panel', this.beside.head, page.element, this.wayPanel, this.detailsPanel);
    const columns = el('div', 'architecture-columns', el('main', 'architecture-main', this.tools.element, this.stage), panel);
    this.element = el('div', 'architecture', this.bar.element, el('div', 'architecture-body', this.side.element, el('div', 'architecture-work', this.report.element, columns)));
    this.draw();
  }

  /** It came on screen. */
  open(): void {
    void this.session.open();
  }

  /** `file`: where the text stands, from the top of the project. */
  showChange(project: Project, text: string, file: string | null): Promise<void> {
    return this.session.showChange(project, text, file);
  }

  resize({ width }: ViewSpaceSize): void {
    this.width = width;
    this.element.classList.toggle('is-narrow', width < NARROW);
    this.draw();
  }

  dispose(): void {
    this.bar.dispose();
    this.element.remove();
  }

  /** Draws anew; what had the focus has it again afterwards. */
  private draw(): void {
    const held = this.element.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset['architectureKey'] : undefined;
    const { session } = this;
    const { change } = session;
    // A first reading ends in another picture: until then there is none, so that nothing moves under the reader.
    const isFirst = session.reading !== null && session.state?.read === null;
    const look = isFirst ? null : session.look;
    if (look?.kind === 'function') {
      this.functions.turnTo(look.picture, look.change);
    } else if (look?.kind === 'system') {
      this.system.turnTo(look.picture);
    }
    this.element.classList.toggle('has-change', change !== null);
    this.bar.draw();
    this.report.draw(change, session.look?.change ?? null, session.unread);
    this.find.setReady(session.state?.read != null);
    this.side.draw(change !== null || (this.width > 0 && this.width < TIGHT));
    this.tools.draw();
    this.beside.draw(change, (session.look?.change?.checked.change.pages.length ?? 0) > 0);
    this.wayPanel.hidden = this.beside.isPage || (look?.kind !== 'function' && look?.kind !== 'system');
    this.detailsPanel.hidden = this.beside.isPage || look?.kind !== 'components';
    this.drawStage(look);
    if (look !== null) {
      this.describe(look, change);
    }
    if (held !== undefined) {
      this.element.querySelector<HTMLElement>(`[data-architecture-key="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
    }
  }

  private drawStage(look: Look | null): void {
    // A picture of another kind begins at its top.
    if (look !== null && look.kind !== this.drawn) {
      this.drawn = look.kind;
      this.stage.scrollTop = 0;
      this.stage.scrollLeft = 0;
    }
    if (look?.kind === 'components') {
      this.components.draw(look, this.width);
      return;
    }
    this.components.clear();
    if (look === null) {
      this.stage.replaceChildren(emptyStage(this.api, this.session, () => this.side.startSearch()));
    } else {
      (look.kind === 'system' ? this.system : this.functions).draw();
    }
  }

  private soughtOf({ kind }: Look): Sought | null {
    return kind === 'function' ? this.functions.sought : kind === 'components' ? this.components.sought : null;
  }

  /** With a change the page goes to what is picked. */
  private describe(look: Look, change: ShownChange | null): void {
    if (change === null) {
      this.named = null;
      return;
    }
    const picked = this.soughtOf(look);
    this.beside.find(this.named?.pick === JSON.stringify(picked) ? this.named.sought : picked, this.session.state?.read?.at ?? '');
  }

  /** A name in the report: the component or the connection in the picture, where it stands there, and its place on the page. */
  private goTo(names: readonly string[]): void {
    const { look } = this.session;
    const owner = names[0]?.split('.')[0] ?? '';
    if (look?.kind === 'function') {
      this.functions.pick(owner, names[0] ?? '');
    } else if (look?.kind === 'components') {
      this.components.pick(owner);
    }
    this.named = { pick: JSON.stringify(look === null ? null : this.soughtOf(look)), sought: { names, about: [owner] } };
    this.beside.turnTo('page');
  }
}
