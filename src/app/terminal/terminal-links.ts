import type { ILinkHandler } from '@xterm/xterm';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { markedLink } from '../../../shared/terminal/osc';

/** The most of an address the hint shows; the host stands above it in any case. */
const SHOWN_ADDRESS = 400;

export interface LinkDeps {
  readonly openLink: (uri: string) => void;
  /** *Ctrl+Click*, beside the host in the hint. */
  readonly openHint: () => string;
}

/**
 * The links of one terminal: addresses that stand in the output, and text a program marked with a target of its own
 * (OSC 8). Both open with Ctrl+click in the system's browser. The text of a marked link can say anything, so its real
 * target shows at the pointer at once.
 */
export class TerminalLinks {
  private hint: HTMLElement | null = null;

  constructor(private readonly deps: LinkDeps) {}

  /** For the option `linkHandler`. Without one xterm.js asks with `confirm()` and opens a window itself. */
  readonly marked: ILinkHandler = {
    activate: (event, uri) => this.open(event, uri),
    hover: (event, uri) => this.show(event, uri),
    leave: () => this.hide(),
  };

  readonly addresses = new WebLinksAddon((event, uri) => this.open(event, uri));

  hide(): void {
    this.hint?.remove();
    this.hint = null;
  }

  private open(event: MouseEvent, uri: string): void {
    const link = event.ctrlKey ? markedLink(uri) : null;
    if (link !== null) {
      this.hide();
      this.deps.openLink(link.href);
    }
  }

  private show(event: MouseEvent, uri: string): void {
    this.hide();
    const link = markedLink(uri);
    if (link === null) {
      return;
    }
    const hint = document.createElement('div');
    hint.className = 'tooltip terminal-link';
    hint.setAttribute('role', 'tooltip');
    const host = document.createElement('div');
    host.className = 'terminal-link-host';
    host.textContent = link.host;
    const key = document.createElement('span');
    key.className = 'tooltip-key';
    key.textContent = this.deps.openHint();
    host.append(key);
    const address = document.createElement('div');
    address.className = 'terminal-link-address';
    address.textContent = link.href.length > SHOWN_ADDRESS ? `${link.href.slice(0, SHOWN_ADDRESS)}…` : link.href;
    hint.append(host, address);
    document.body.append(hint);
    const left = Math.min(event.clientX, window.innerWidth - hint.offsetWidth - 4);
    const above = event.clientY - hint.offsetHeight - 12;
    hint.style.left = `${Math.max(4, left)}px`;
    hint.style.top = `${above >= 4 ? above : event.clientY + 20}px`;
    this.hint = hint;
  }
}
