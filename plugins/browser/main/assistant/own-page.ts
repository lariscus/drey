/** A page of the owner's own tab as the Assistant uses it: its text comes without the addresses of links and with the address it stands at. */
import type { WebContents } from 'electron';
import { placeOf } from '../own-pages.js';
import type { PageFacts } from './needs-you.js';
import { askReading } from './reading-script.js';
import { TabPage } from './tab-page.js';

const TRIES = 3;
/** What the server answered to him is his to deal with: nothing is loaded again for the Assistant. */
const FINE = 200;

export class OwnPage extends TabPage {
  constructor(contents: WebContents) {
    super(contents, { keepsAsking: true });
  }

  override async facts(): Promise<PageFacts> {
    return { ...(await super.facts()), status: FINE };
  }

  override async html(): Promise<{ readonly url: string; readonly title: string; readonly html: string }> {
    for (let left = TRIES; left > 0; left -= 1) {
      const before = this.visits;
      const url = placeOf(this.contents);
      const said = (await askReading(this.contents, 'dreyReading.own()')) as { at?: unknown; html?: unknown } | null;
      if (url !== null && before === this.visits && said?.at === url && typeof said.html === 'string') {
        return { url, title: this.contents.getTitle(), html: said.html };
      }
      await this.settled();
    }
    throw new Error('kept-changing');
  }
}
