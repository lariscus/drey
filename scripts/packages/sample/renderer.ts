/** The window side of the sample: bundled into one ES module for a browser, as a plugin's window part and the phone page are. */
import type { DreyPluginApi, PlanCardView } from '@drey/plugin-sdk/renderer';
import { createI18n, loadCatalog, silentMissingKey } from '@drey/kernel/i18n';
import { noteHeadings } from '@drey/kernel/markdown/note-sections';
import { createPlanCard } from '@drey/ui/cards/plan-card';
import type { MarkdownViewHandle } from '@drey/ui/markdown-surface/create-view';
import { MEMORY_LINES_MAX } from '@drey/companion';
import { TEXTS } from './keys';

const VIEW: PlanCardView = { id: 'T-1', parts: [] };

export async function draw(host: HTMLElement): Promise<{ readonly card: string; readonly text: string; readonly sections: number; readonly max: number }> {
  const i18n = createI18n({ locale: 'en', catalog: { ...loadCatalog('en'), ...TEXTS }, onMissing: silentMissingKey });
  const card = createPlanCard(VIEW, { t: (key, params) => i18n.t(key, params) });
  host.append(card.element);
  const { createMarkdownView } = await import('@drey/ui/markdown-surface/create-view');
  const view: MarkdownViewHandle = createMarkdownView({ parent: host, doc: '# One\n\ntext', mode: 'live', editable: true });
  const text = view.getDoc();
  view.destroy();
  return { card: card.element.className, text, sections: noteHeadings('# One\n\n## Two\n').length, max: MEMORY_LINES_MAX };
}

export function activate(api: DreyPluginApi): void {
  void api.i18n.t('sample.greeting', { name: 'Drey' });
}
