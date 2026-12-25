import type { CommentKept, DocumentMessage, DocumentText, DocumentThread, MainPluginContext } from '../../../shared/plugin-api';
import { checkChange, parseChange } from '../../../shared/architecture-change';
import { CHANGE, PAGE_NOW, PAGE_PATH, PLAN_ID, PLAN_TITLE, type PlanCalls, type PlanThreads } from '../shared/sample-plan';

/**
 * A document with comments (SDK 1.236): the plugin keeps the threads, here in memory, and registers the document, so
 * the comment tools find it. What the user wrote is seen by programs only once it is sent.
 */
export function keepPlanComments(ctx: MainPluginContext): void {
  let threads: DocumentThread[] = [];
  let texts: readonly DocumentText[] = [];
  let count = 0;

  /** It belongs to the first vault, so only who may read that one gets it. */
  const folder = async (): Promise<string | null> => (await ctx.vault.listVaults())[0]?.path ?? null;

  const message = (said: Pick<DocumentMessage, 'author' | 'text' | 'by'>): DocumentMessage => ({ ...said, id: `m${(count += 1)}`, at: new Date().toISOString() });
  const change = (next: DocumentThread[]): PlanThreads => {
    threads = next;
    ctx.ipc.emit('plan.changed', threads);
    return threads;
  };
  const alter = (id: string, how: (thread: DocumentThread) => DocumentThread): CommentKept => {
    if (!threads.some((one) => one.id === id)) {
      return { kept: false, reason: 'The thread is gone.' };
    }
    change(threads.map((one) => (one.id === id ? how(one) : one)));
    return { kept: true, thread: id };
  };
  const begin = ({ part, heading, quote, occurrence }: Pick<DocumentThread, 'part' | 'heading' | 'quote' | 'occurrence'>, first: DocumentMessage): CommentKept => {
    const id = `c${(count += 1)}`;
    change([...threads, { id, part, heading, quote, ...(occurrence === undefined ? {} : { occurrence }), resolved: false, messages: [first] }]);
    return { kept: true, thread: id };
  };
  const answer = (id: string, said: DocumentMessage): CommentKept => alter(id, (one) => ({ ...one, messages: [...one.messages, said] }));

  ctx.comments.registerDocuments({
    list: async () => [{ id: PLAN_ID, title: PLAN_TITLE, folder: await folder() }],
    read: async (id) => (id === PLAN_ID ? { id, title: PLAN_TITLE, folder: await folder(), texts, threads } : null),
    add: (_id, comment) => Promise.resolve(begin(comment, message(comment))),
    reply: (_id, thread, said) => Promise.resolve(answer(thread, message(said))),
    resolve: (_id, thread, resolved) => Promise.resolve(alter(thread, (one) => ({ ...one, resolved }))),
  });

  const handle = <K extends keyof PlanCalls>(name: K, run: (input: PlanCalls[K]) => unknown): void => ctx.ipc.handle(name, (input) => run(input as PlanCalls[K]));
  const mine = (text: string): DocumentMessage => message({ author: 'You', text, by: 'owner' });
  handle('plan.change', () => checkChange(parseChange(CHANGE), { unread: 'this is a sample' }, () => PAGE_NOW, [PAGE_PATH]));
  handle('plan.threads', (now) => {
    texts = now.texts;
    return threads;
  });
  handle('plan.add', (comment) => begin(comment, mine(comment.text)));
  handle('plan.reply', ({ thread, text }) => answer(thread, mine(text)));
  handle('plan.resolve', ({ thread, resolved }) => alter(thread, (one) => ({ ...one, resolved })));
  handle('plan.remove', ({ thread }) => change(threads.filter((one) => one.id !== thread)));
  // What sending means is the plugin's: here only that programs see it from now on.
  handle('plan.send', () => change(threads.map((one) => ({ ...one, messages: one.messages.map((said) => (said.by === 'owner' ? { ...said, sent: true } : said)) }))));
}
