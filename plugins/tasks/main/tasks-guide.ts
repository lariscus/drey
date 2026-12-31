/**
 * The guide `tasks` (ADR-0175): how a task is written, after the grammar in `plugins/tasks/shared/task-line.ts`. Prompt
 * text.
 */
import type { PluginGuide } from '../../../shared/plugin-api';

const TEXT = `# Tasks

A task is one line in a note. There is no other place for it: the Tasks panel lists these lines from all notes.

\`\`\`markdown
- [ ] Clarify image rights with the editor 📅 2026-10-14 ⏫
- [x] Book the room ✅ 2026-10-02
\`\`\`

- Write a task as a list item with a box: \`- [ ]\` open, \`- [x]\` done. A line that has #task in it and no box is a task too, done with #task/done. Write new ones with a box, without #task.
- Due date: 📅, a space and the date as YYYY-MM-DD, on the same line. Work out the date yourself: "Friday" is not understood. Without a date the owner gave, write none.
- Reminder at a time: ⏰, a space, the date and the time as YYYY-MM-DD HH:MM, for example \`- [ ] Call the garage ⏰ 2026-10-14 17:00\`. Write it when the owner wants to be reminded at a time; it needs no 📅 beside it. Drey notifies him then, by the clock of this computer. Where he names no note, add the line to today's daily note. Say in a few words that Drey has to be running at that time; what falls while it is closed comes at the next start.
- Priority: 🔺 highest, ⏫ high, 🔽 low, with a space before it. No sign is normal, which is the usual case.
- Done: put x into the box and ✅ with the day it was done at the end of the line. To open it again, take out both.
- The rest of the line is what is to be done: one thing, short, and understandable without the text around it.
- A task takes the #tags of the section it stands in, and one written on its own line. That is how a person or a topic is given to it: put the tag on the line when it is not the section's.
- There are no repeating tasks. Once a day, while it runs, Drey says how many are due or overdue, unless the owner switched that off.
- Tasks in a code block and in the templates folder do not count.

When the owner asks to mark one as done, change only its line, and leave its words as they are.`;

export const tasksGuide: PluginGuide = {
  id: 'tasks',
  when: 'how a task or a reminder ("remind me at five") is written in a note: box, due date, time, priority, done',
  text: () => TEXT,
};
