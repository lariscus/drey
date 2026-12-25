import type { ChangeReportView, CommentTarget, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { PLAN_ID, REPORT_PART, STEPS, STEPS_HEADING, STEPS_PART, type PlanThreads } from '../shared/sample-plan';

const KIND = 'sample-plan';

/** A document of the plugin's own that takes comments (SDK 1.236): a report and a Markdown view, with one list beside both. */
export function registerPlanPage(api: DreyPluginApi): void {
  api.ui.registerDocKind({
    kind: KIND,
    icon: 'message-square',
    serialize: () => null,
    restore: (path) => void api.documents.addDoc(KIND, path, 'Sample plan'),
    statusText: () => 'sample plan',
    mount: (host) => {
      let leave: (() => void) | null = () => undefined;
      void api.backend.invoke('plan.change', null).then((change) => {
        // The tab may be closed by now.
        leave = leave === null ? null : mountPlan(api, host, { key: PLAN_ID, change: change as ChangeReportView['change'] });
      });
      return () => {
        leave?.();
        leave = null;
      };
    },
  });
  api.commands.register({ id: 'sample.plan', label: 'Sample: open the plan with comments', run: () => void api.documents.addDoc(KIND, `${KIND}://${PLAN_ID}`, 'Sample plan') });
}

function mountPlan(api: DreyPluginApi, host: HTMLElement, view: ChangeReportView): () => void {
  const kept = async (name: string, input: unknown): Promise<string | null> => ((await api.backend.invoke(name, input)) as { readonly thread?: string }).thread ?? null;
  const list = api.ui.createCommentList({
    threads: [],
    onAdd: (target: CommentTarget, text) => kept('plan.add', { ...target, text }),
    onReply: async (thread, text) => (await kept('plan.reply', { thread, text })) !== null,
    onResolve: async (thread, resolved) => (await kept('plan.resolve', { thread, resolved })) !== null,
    onRemove: async (thread) => api.backend.invoke('plan.remove', { thread }).then(() => true),
    mayRemove: ({ messages }) => messages[0]?.by === 'owner',
  });
  const report = api.ui.createChangeReport(view, {}, { list, part: REPORT_PART });
  const steps = api.ui.createMarkdownView({ content: STEPS, mode: 'view', comments: { list, part: STEPS_PART, heading: STEPS_HEADING } });

  const content = document.createElement('div');
  const heading = document.createElement('h2');
  heading.textContent = STEPS_HEADING;
  heading.style.font = '600 var(--fs-text)/1.6 sans-serif';
  content.append(report.element, heading, steps.element);

  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', padding: 'var(--space-2) 0' });
  const button = (label: string, run: () => void): void => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'btn';
    node.textContent = label;
    node.addEventListener('click', run);
    row.append(node);
  };
  button('Comment on the plan', () => list.start());
  button('Send', () => void api.backend.invoke('plan.send', null));

  const root = document.createElement('div');
  Object.assign(root.style, { flex: '1', minHeight: '0', overflow: 'auto', padding: 'var(--space-4)' });
  root.append(row, list.page(content));
  host.append(root);

  const off = api.backend.on('plan.changed', (threads) => list.update(threads as PlanThreads));
  const texts = [...report.texts(), { part: STEPS_PART, heading: STEPS_HEADING, text: STEPS }];
  void api.backend.invoke('plan.threads', { texts }).then((threads) => list.update(threads as PlanThreads));
  return () => {
    off();
    steps.dispose();
    report.dispose();
    list.dispose();
    root.remove();
  };
}
