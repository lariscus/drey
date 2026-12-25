import type { DreyPluginApi, ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import type { Place } from '../shared/functions/function-picture';
import type { ComponentLook, Project } from '../shared/messages';
import { Bar } from './bar';
import { Canvas, type Chosen } from './canvas';
import { Details } from './details';
import { el } from './dom';
import { emptyStage } from './empty-stage';
import { Find } from './find';
import { FunctionView } from './functions/function-view';
import { OpenCode } from './open-code';
import type { Requests } from './requests';
import { Session } from './session';
import { Side } from './side';
import { SystemView } from './system/system-view';
import { Tools } from './tools';

/** Below this width the panel stands under the picture. */
const NARROW = 1000;
/** Below this width the left side folds by itself, so that the picture keeps its place beside the panel. */
const TIGHT = 1240;
/** Around the picture, for the padding and a scrollbar. */
const EDGE = 44;

/** The whole view: where one is, what the project does, the picture, and beside it the way or what was clicked. */
export class ArchitectureView {
  readonly element: HTMLElement;
  private readonly session: Session;
  private readonly bar: Bar;
  private readonly side: Side;
  private readonly tools: Tools;
  private readonly find: Find;
  private readonly functions: FunctionView;
  private readonly system: SystemView;
  private readonly details: Details;
  private readonly code: OpenCode;
  private readonly stage = el('div', 'architecture-stage');
  private readonly wayPanel = el('div', 'function-panel');
  private readonly detailsPanel = el('div', 'architecture-details');
  private canvas: Canvas | null = null;
  private drawn: { readonly look: ComponentLook; readonly room: number } | null = null;
  private chosen: Chosen | null = null;
  private width = 0;

  /** `onChangeClosed` is told when the reader closes a change. */
  constructor(
    private readonly api: DreyPluginApi,
    requests: Requests,
    onChangeClosed: () => void,
  ) {
    const session = new Session(requests, () => this.draw());
    this.session = session;
    this.code = new OpenCode(api);
    const open = (place: Place): void => void this.code.open(session.project, place);
    const closed = (file: string): string | null => this.code.closed(session.project, file);
    const showComponent = (id: string): void => {
      this.find.clear();
      void session.show({ kind: 'component', id });
    };
    this.bar = new Bar(api, session, { closeChange: () => void session.closeChange().then(onChangeClosed), openPage: (file) => open({ file, line: 1 }), closed, inside: () => this.functions.shown?.inside ?? null });
    this.find = new Find(api, { search: (letters) => (session.project === null ? Promise.resolve([]) : requests.search(session.project.root, letters)), show: showComponent });
    this.side = new Side(api, session, this.find, () => this.draw(), (id) => {
      // Whoever picks a function wants its picture and its way, not what he looked at in it before.
      this.functions.change({ inside: null, chosen: null });
      void session.show({ kind: 'function', id });
    });
    const isEdited = (file: string): boolean => session.state?.read?.edited.includes(file) === true;
    this.functions = new FunctionView(api, this.stage, this.wayPanel, { open, closed, showComponent, isEdited, onChange: () => this.draw() });
    const showFunction = (id: string, name: string): void => void session.show({ kind: 'function', id }).then(() => this.functions.change({ inside: null, chosen: { kind: 'block', name } }));
    this.system = new SystemView(this.stage, this.wayPanel, { api, open, closed, isEdited, showFunction }, () => this.draw());
    this.tools = new Tools(api, session, this.functions);
    this.details = new Details(api, this.detailsPanel, {
      show: showComponent,
      doubts: (id) => (session.project === null ? Promise.resolve(null) : requests.doubts(session.project.root, id).catch(() => null)),
    });
    const work = el('div', 'architecture-work', el('main', 'architecture-main', this.tools.element, this.stage), el('aside', 'architecture-panel', this.wayPanel, this.detailsPanel));
    this.element = el('div', 'architecture', this.bar.element, el('div', 'architecture-body', this.side.element, work));
    this.draw();
  }

  /** It came on screen. */
  open(): void {
    void this.session.open();
  }

  showChange(project: Project, text: string): Promise<void> {
    return this.session.showChange(project, text);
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
    // A first reading ends in another picture: until then there is none, so that nothing moves under the reader.
    const isFirst = session.reading !== null && session.state?.read === null;
    const look = isFirst ? null : session.look;
    if (look?.kind === 'function') {
      this.functions.turnTo(look.picture);
    } else if (look?.kind === 'system') {
      this.system.turnTo(look.picture);
    }
    this.bar.draw();
    this.find.setReady(session.state?.read != null);
    this.side.draw(this.width > 0 && this.width < TIGHT);
    this.tools.draw();
    this.wayPanel.hidden = look?.kind !== 'function' && look?.kind !== 'system';
    this.detailsPanel.hidden = look?.kind !== 'components';
    if (look?.kind === 'components') {
      this.drawComponents(look);
    } else {
      [this.canvas, this.drawn, this.chosen] = [null, null, null];
      if (look === null) {
        this.stage.replaceChildren(emptyStage(this.api, session, () => this.side.startSearch()));
      } else {
        (look.kind === 'system' ? this.system : this.functions).draw();
      }
    }
    if (held !== undefined) {
      this.element.querySelector<HTMLElement>(`[data-architecture-key="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
    }
  }

  private drawComponents(look: ComponentLook): void {
    const room = Math.max(0, (this.stage.clientWidth || this.width) - EDGE);
    if (this.drawn !== null && this.drawn.look === look && this.drawn.room === room) {
      return;
    }
    const { picture } = look;
    const isSame = this.drawn?.look.picture.middle[0]?.id === picture.middle[0]?.id && this.drawn?.look.title === look.title;
    this.drawn = { look, room };
    this.canvas = new Canvas(this.api, picture, room, (chosen) => this.choose(chosen));
    const { scrollLeft, scrollTop } = this.stage;
    this.stage.replaceChildren(this.canvas.element, ...this.notes(look));
    this.stage.scrollTo?.(isSame ? { left: scrollLeft, top: scrollTop } : { left: 0, top: 0 });
    const only = picture.middle.length === 1 ? ({ kind: 'component', id: picture.middle[0]!.id } as const) : null;
    this.choose(isSame && isIn(this.chosen, look) ? this.chosen : only);
    if (!isSame) {
      this.canvas.reveal(picture.middle[0]?.id ?? '');
    }
  }

  private choose(chosen: Chosen | null): void {
    this.chosen = chosen;
    this.canvas?.mark(chosen);
    if (this.drawn !== null) {
      this.details.show(chosen, this.drawn.look.picture);
    }
  }

  private notes({ picture: { middle, links, rest, noRoom } }: ComponentLook): readonly HTMLElement[] {
    const { t } = this.api.i18n;
    const isKnown = middle.some(({ standing }) => standing === 'code');
    return [
      ...(middle.some(({ standing }) => standing === 'unread') ? [el('p', 'architecture-note', t('architecture.picture.unread_note'))] : []),
      ...(isKnown && links.length === 0 && rest.length === 0 ? [el('p', 'architecture-note', t('architecture.picture.nobody'))] : []),
      ...(noRoom.length === 0 ? [] : [el('p', 'architecture-note', t('architecture.picture.no_room', { names: noRoom.join(', ') }))]),
    ];
  }
}

function isIn(chosen: Chosen | null, { picture: { middle, left, right, links } }: ComponentLook): boolean {
  if (chosen?.kind === 'component') {
    return [...middle, ...left, ...right].some(({ id }) => id === chosen.id);
  }
  return chosen?.kind === 'link' && links.some(({ from, to }) => from === chosen.from && to === chosen.to);
}
