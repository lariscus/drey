/**
 * A spoken conversation in the composer (SDK 1.254, `ScreenTalk`): a plugin says when the microphone goes on and when the
 * message goes out; what the user does in the field meanwhile is told to it. One at a time. It is over with the chat it
 * was begun in, and with the composer.
 */
import type { ScreenState, ScreenTalk, Talk, TalkListener, TalkLook } from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ComposerListening } from './composer-listening';
import { screenState } from './screen-state';
import type { SendRing } from './send-ring';
import type { TargetController } from './targets';

/** What the conversation moves in the composer. */
export interface TalkField {
  readonly listening: ComposerListening;
  readonly ring: SendRing;
  /** As Enter. */
  send(): void;
  focus(): void;
  key(): string;
  homeOf(key: string): string;
}

interface Running {
  readonly on: TalkListener;
  key: string;
}

const NO_DIALOG: ConversationHostParts['dialog'] = { open: () => false, onChange: () => () => undefined };
const NOTHING: TalkLook = { words: null, ring: 0 };

export class ComposerTalk implements ScreenTalk {
  private field: TalkField | null = null;
  private running: Running | null = null;
  private look = NOTHING;
  /** Menus of the field, and what they opened, that wait for his choice. */
  private choosing = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly targets: Pick<TargetController, 'thread' | 'busy'>,
    private readonly dialog: ConversationHostParts['dialog'] = NO_DIALOG,
  ) {}

  attach(field: TalkField): void {
    this.field = field;
  }

  get active(): boolean {
    return this.running !== null;
  }

  /** What stands in the empty field while the microphone is off. */
  get words(): string | null {
    return this.look.words;
  }

  state(): ScreenState {
    return screenState(this.targets, { dialog: this.dialog.open(), menu: this.choosing > 0 });
  }

  /** He chooses in a menu of the field, or in what it opened, until the returned function is called. */
  hold(): () => void {
    let held = true;
    this.choosing += 1;
    this.changed();
    return () => {
      if (held) {
        held = false;
        this.choosing -= 1;
        this.changed();
      }
    };
  }

  refused(): string | null {
    return this.field?.listening.refusal ?? null;
  }

  /** A dialog came or went, or `refused()` changed; what the targets tell is told by them. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    const off = this.dialog.onChange(listener);
    return () => {
      off();
      this.listeners.delete(listener);
    };
  }

  /** `state()` changed by the field itself, or `refused()` did. */
  changed(): void {
    [...this.listeners].forEach((listener) => listener());
  }

  begin(on: TalkListener): Talk {
    this.over();
    const running: Running = { on, key: this.field?.key() ?? '' };
    if (navigator.userActivation?.isActive === false) {
      queueMicrotask(() => on.over()); // nobody pressed anything
    } else {
      this.running = running;
      this.field?.focus();
    }
    const mine = (act: (field: TalkField) => void): void => {
      if (this.running === running && this.field !== null) {
        act(this.field);
      }
    };
    return {
      listen: (wanted) => mine(({ listening }) => (wanted ? listening.start() : listening.keep())),
      send: () => mine((field) => field.send()),
      show: (look) => mine(() => this.draw(look)),
      end: () => mine(() => this.close()),
    };
  }

  /** The microphone was pressed. False: no conversation runs. */
  press(): boolean {
    const { running, field } = this;
    if (running === null || field === null) {
      return false;
    }
    if (!field.listening.open) {
      running.on.pressed();
    } else if (!field.listening.closing) {
      this.over();
    }
    return true;
  }

  /** He changes the text himself: nothing goes out until he sends it. */
  typing(): void {
    this.field?.listening.keep();
    this.running?.on.typing();
  }

  /** A click into the text or a selection by keyboard while the microphone is on is the beginning of a correction. */
  selecting(text: string): void {
    if (this.running !== null && text.trim() !== '' && this.field?.listening.open === true) {
      this.typing();
    }
  }

  sending(): void {
    this.running?.on.sending();
  }

  sent(): void {
    this.running?.on.sent();
  }

  /** Before the field shows the conversation on screen. */
  follow(): void {
    const { running, field } = this;
    if (running === null || field === null) {
      return;
    }
    if (field.homeOf(running.key) === field.key()) {
      running.key = field.key();
    } else {
      this.over();
    }
  }

  /** False: none ran. */
  over(): boolean {
    const { running } = this;
    if (running !== null) {
      this.close();
      running.on.over();
    }
    return running !== null;
  }

  private close(): void {
    this.running = null;
    this.field?.listening.keep();
    this.draw(NOTHING);
  }

  private draw(look: TalkLook): void {
    const other = look.words !== this.look.words;
    this.look = look;
    this.field?.ring.show(look.ring);
    if (other) {
      this.field?.listening.paint();
    }
  }
}
