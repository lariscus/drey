/**
 * The pages in the owner's own tabs, for the core that asked whether it may read them (ADR-0183). A tab can go elsewhere
 * at any moment, so a text counts only when the page itself said, together with the text, that it stands at the address
 * the core let through, and the tab went nowhere from before the question until after the answer.
 */
import type { WebContents } from 'electron';
import type { OwnTab, OwnTabText, TabPass } from '../../../shared/plugin-api/web-tabs.js';
import type { BrowserTabId } from '../shared/browser.js';
import { askReading } from './assistant/reading-script.js';

export interface OwnPagesPorts {
  /** Every tab of his that has a page. */
  pages(): readonly (readonly [BrowserTabId, WebContents])[];
}

/** Where the page stands that is shown, not one that is only on its way; without a name and password in it. Null: no page of the web. */
export function placeOf(contents: Pick<WebContents, 'mainFrame'>): string | null {
  const { url, origin } = contents.mainFrame;
  // The page that says why another did not load keeps that one's address, and has no origin.
  if (!URL.canParse(url) || origin === 'null') {
    return null;
  }
  const place = new URL(url);
  place.username = '';
  place.password = '';
  return /^https?:$/.test(place.protocol) ? place.href : null;
}

export class OwnPages {
  constructor(private readonly ports: OwnPagesPorts) {}

  ownTabs(): readonly OwnTab[] {
    return this.ports.pages().flatMap(([id, contents]) => {
      const url = isUsable(contents) ? placeOf(contents) : null;
      return url === null ? [] : [{ id, url, title: contents.getTitle() }];
    });
  }

  async readOwn(id: string, pass: TabPass): Promise<OwnTabText | null> {
    const contents = this.ports.pages().find(([one]) => one === id)?.[1];
    if (contents === undefined || !isUsable(contents) || placeOf(contents) !== pass.url) {
      return null;
    }
    let moved = false;
    const moves = (): void => void (moved = true);
    contents.on('did-navigate', moves);
    contents.on('render-process-gone', moves);
    try {
      const said = (await askReading(contents, 'dreyReading.own()')) as { at?: unknown; html?: unknown } | null;
      const title = contents.isDestroyed() ? '' : contents.getTitle();
      if (moved || !isUsable(contents) || placeOf(contents) !== pass.url || said?.at !== pass.url || typeof said.html !== 'string') {
        return null;
      }
      return { url: pass.url, title, html: said.html };
    } finally {
      if (!contents.isDestroyed()) {
        contents.removeListener('did-navigate', moves);
        contents.removeListener('render-process-gone', moves);
      }
    }
  }
}

const isUsable = (contents: WebContents): boolean => !contents.isDestroyed() && !contents.isCrashed();
