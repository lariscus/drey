import type { TabReleases } from './tab-releases';
import type { MainWebTabsApi, SitesCheck, TabsCheck, WebTabAnswer, WebTabReader } from '../../shared/plugin-api/web-tabs';

/** The one plugin whose tabs show web pages. */
const OWNER = 'browser';

/** The door between the core and the plugin that owns web tabs (`ctx.webTabs`, ADR-0177): one reader, or none. */
export class WebTabs {
  private current: WebTabReader | null = null;

  constructor(
    private readonly check: SitesCheck,
    private readonly checkTab: TabsCheck,
    private readonly releases: Pick<TabReleases, 'answer'> = { answer: () => false },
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

  answer(needId: string, answer: WebTabAnswer): boolean {
    // The card of a release is the core's own: no plugin can answer for him there.
    return this.releases.answer(needId, answer) || (this.current?.answer(needId, answer) ?? false);
  }

  /** False: the plugin is off, so there is nothing it could clear. */
  async clear(): Promise<boolean> {
    await this.current?.clear();
    return this.current !== null;
  }
}
