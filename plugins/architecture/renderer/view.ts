import type { DreyPluginApi, ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import type { Look, Project } from '../shared/messages';
import { Bar } from './bar';
import { Canvas, type Chosen } from './canvas';
import { Details } from './details';
import { el } from './dom';
import type { Requests } from './requests';
import { Session } from './session';

/** Below this width the details stand under the picture. */
const NARROW = 1000;
/** Around the picture, for the padding and a scrollbar. */
const EDGE = 44;

/** The whole view: the bar, the picture and the details beside it. */
export class ArchitectureView {
  readonly element: HTMLElement;
  private readonly session: Session;
  private readonly bar: Bar;
  private readonly details: Details;
  private readonly stage = el('div', 'architecture-stage');
  private canvas: Canvas | null = null;
  private drawn: { readonly look: Look; readonly room: number } | null = null;
  private chosen: Chosen | null = null;
  private width = 0;

  /** `onChangeClosed` is told when the reader closes a change. */
  constructor(
    private readonly api: DreyPluginApi,
    requests: Requests,
    onChangeClosed: () => void,
  ) {
    this.session = new Session(requests, () => this.draw());
    this.bar = new Bar(api, this.session, () => void this.session.closeChange().then(onChangeClosed));
    this.details = new Details(api, {
      show: (id) => void this.session.show({ kind: 'component', id }),
      search: (letters) => (this.session.project === null ? Promise.resolve([]) : requests.search(this.session.project.root, letters)),
      doubts: (id) => (this.session.project === null ? Promise.resolve(null) : requests.doubts(this.session.project.root, id).catch(() => null)),
    });
    this.element = el('div', 'architecture', this.bar.element, el('div', 'architecture-body', this.stage, this.details.element));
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

  private draw(): void {
    const { session } = this;
    this.bar.draw();
    this.details.setReady(session.state?.read != null);
    // A first reading ends in another picture: until then there is none, so that nothing moves under the reader.
    const isFirst = session.reading !== null && session.state?.read === null;
    if (session.look === null || isFirst) {
      [this.canvas, this.drawn, this.chosen] = [null, null, null];
      this.stage.replaceChildren(this.empty());
      this.details.clear();
    } else {
      this.drawPicture(session.look);
    }
  }

  private drawPicture(look: Look): void {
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

  private notes({ picture: { middle, links, rest, noRoom } }: Look): readonly HTMLElement[] {
    const { t } = this.api.i18n;
    const isKnown = middle.some(({ standing }) => standing === 'code');
    return [
      ...(middle.some(({ standing }) => standing === 'unread') ? [el('p', 'architecture-note', t('architecture.picture.unread_note'))] : []),
      ...(isKnown && links.length === 0 && rest.length === 0 ? [el('p', 'architecture-note', t('architecture.picture.nobody'))] : []),
      ...(noRoom.length === 0 ? [] : [el('p', 'architecture-note', t('architecture.picture.no_room', { names: noRoom.join(', ') }))]),
    ];
  }

  /** Without a picture: one plain sentence that says what is missing. */
  private empty(): HTMLElement {
    const { t } = this.api.i18n;
    const { projects, state, reading, unread, wanted, hasFailed } = this.session;
    const say = (text: string): HTMLElement => this.api.ui.state({ kind: 'empty', text });
    if (hasFailed) {
      return this.api.ui.state({ kind: 'failed', text: t('architecture.state.failed') });
    }
    if (projects?.length === 0) {
      return say(t('architecture.state.no_project'));
    }
    if (state?.head === null) {
      return say(t('architecture.unread.no_commit'));
    }
    if (state?.hasCode === false) {
      return say(t('architecture.unread.no_code'));
    }
    if (state === null || (reading !== null && state.read === null)) {
      return this.api.ui.state({ kind: 'loading', text: t('architecture.state.loading') });
    }
    if (state.read === null) {
      return say(unread === null ? t('architecture.bar.no_facts') : t(`architecture.unread.${unread}`));
    }
    return say(t(wanted === null ? 'architecture.state.pick' : 'architecture.state.gone'));
  }
}

function isIn(chosen: Chosen | null, { picture: { middle, left, right, links } }: Look): boolean {
  if (chosen?.kind === 'component') {
    return [...middle, ...left, ...right].some(({ id }) => id === chosen.id);
  }
  return chosen?.kind === 'link' && links.some(({ from, to }) => from === chosen.from && to === chosen.to);
}
