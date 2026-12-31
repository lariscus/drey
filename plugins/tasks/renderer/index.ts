import { onDayChange } from '../../../shared/day-change.js';
import type { PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { taskMarksExtension } from './editor-marks.js';
import { reminderSettings, startReminders } from './reminders.js';
import { taskCompletionExtension } from './task-completion.js';
import { TaskList } from './task-list.js';
import { startTimedReminders } from './timed-reminders.js';
import { taskToggle } from './task-toggle.js';
import { TasksPanel } from './tasks-panel.js';

/** What the host does not end by itself: the timers. */
let stops: (() => void)[] = [];

/** The window's half: the panel, the task lines in the editor, the daily reminder, and those at a time. */
const plugin: PluginRendererModule = {
  activate(api) {
    const { t } = api.i18n;
    const list: TaskList = new TaskList(api, () => {
      void reminders.check();
      void timed.check();
    });
    const panel = new TasksPanel(api, list);
    const reminders = startReminders(api, list, () => panel.open());
    const timed = startTimedReminders(api, list);
    stops = [() => list.stop(), reminders.stop, timed.stop, onDayChange(list.changed)];

    const toggle = taskToggle(api.editor.cm);
    api.editor.registerExtension('both', () => toggle.extension);
    api.editor.registerExtension('both', () => taskCompletionExtension(api));
    api.editor.registerExtension('both', () => taskMarksExtension(api));
    api.ui.registerMenuContributions([
      {
        menu: 'selection',
        label: t('tasks.menu.toggle_done'),
        hint: t('tasks.menu.toggle_done.keys'),
        run: toggle.run,
      },
    ]);

    api.ui.registerWidget(panel.widget);
    api.ui.registerSettingsPage(reminderSettings(api));
    api.commands.register({ id: 'tasks.open', label: t('tasks.panel.command'), run: () => panel.open() });
  },

  deactivate() {
    stops.forEach((stop) => stop());
    stops = [];
  },
};

export default plugin;
