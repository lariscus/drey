import type { TabReleases } from './tab-releases';
import type { MainWebTabsApi, SitesCheck, TabsCheck, WebTabAnswer, WebTabReader } from '../../shared/plugin-api/web-tabs';

/** The one plugin whose tabs show web pages. */
const OWNER = 'browser';
/** The one plugin that shows him the cards. */
const CHAT = 'assistant';

/** The door between the core and the plugin that owns web tabs (`ctx.webTabs`, ADR-0177): one reader, or none. */
export class WebTabs {
  private current: WebTabReader | null = null;

  constructor(
    private readonly check: SitesCheck,
    private readonly checkTab: TabsCheck,
    private readonly releases: Pick<TabReleases, 'answer' | 'chatOver'> = { answer: () => false, chatOver: () => undefined },
  ) {}

  get reader(): WebTabReader | null {
    return this.current;
  }

  /** What another plugin registers would hear every address the model opens. */
  register(pluginId: string, make: Parameters<MainWebTabsApi['registerReader']>[0]): () => void {
    if (pluginId !== OWNER) {
      throw new Error(`ctx.webTabs.registerReader: only the plugin "${OWNER}" reads pages in tabs, not "${pluginId}"`);
    }
    const reader = make(this.check, this.checkTab);
    this.current = reader;
    return () => {
      if (this.current === reader) {
        this.current = null;
      }
    };
  }

  /** His press on a card. What another plugin says is no answer of his. */
  answer(pluginId: string, needId: string, answer: WebTabAnswer): boolean {
    if (pluginId !== CHAT) {
      return false;
    }
    return this.releases.answer(needId, answer) || (answer !== 'own-app' && (this.current?.answer(needId, answer) ?? false));
  }

  /** The chat, or the folder of chats, at `place` was stopped, deleted, renamed or moved. */
  chatOver(place: string): void {
    this.releases.chatOver(place);
  }

  /** False: the plugin is off, so there is nothing it could clear. */
  async clear(): Promise<boolean> {
    await this.current?.clear();
    return this.current !== null;
  }
}
