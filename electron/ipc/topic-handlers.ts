import { ipcMain } from 'electron';
import { IPC_CHANNELS, type TopicMonthRequest, type TopicProblem } from '../../shared/ipc-api';
import type { SdkTaskRecord } from '../../shared/plugin-api';
import { i18n } from '../../shared/i18n';
import type { DailyNotePlace } from '../daily-note';
import type { PluginHost } from '../plugin-host';
import type { DayEntryWriter } from '../quick-capture';
import type { TopicPages } from '../topic-page';

export interface TopicHandlerDeps {
  pluginHost: Pick<PluginHost, 'getTaskQueryProvider'>;
  topicPages: TopicPages;
  dayEntries: Pick<DayEntryWriter, 'add'>;
}

/** The topic page's calls. What it changes answers with the reason when it was not done, for the page to show. */
export function registerTopicHandlers({ pluginHost, topicPages, dayEntries }: TopicHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.topicPage, (_event, topic: string) => topicPages.page(topic));
  ipcMain.handle(IPC_CHANNELS.topicState, (_event, topic: string) => topicPages.state(topic));
  ipcMain.handle(IPC_CHANNELS.topicMonth, (_event, request: TopicMonthRequest) => topicPages.month(request));
  ipcMain.handle(IPC_CHANNELS.topicWrite, async (_event, topic: string, text: string) => {
    let note: DailyNotePlace | null = null;
    const problem = await problemOf(dayEntries.add({ text, clipping: null, topic }).then((place) => (note = place)));
    if (note !== null) {
      await topicPages.reread(note).catch(() => undefined); // The entry is written: the index follows by itself too.
    }
    return problem;
  });
  ipcMain.handle(IPC_CHANNELS.topicSetDone, (_event, task: SdkTaskRecord, done: boolean) => {
    const provider = pluginHost.getTaskQueryProvider();
    return provider === null ? i18n.t('topic.tasks_off') : problemOf(provider.setDone(task, done));
  });
}

async function problemOf(work: Promise<unknown>): Promise<TopicProblem> {
  try {
    await work;
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
