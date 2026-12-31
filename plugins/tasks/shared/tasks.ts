/** The tasks of a note, and how one of them is found again and changed. */
import { frontmatterEnd, frontmatterLineCount } from '../../../shared/frontmatter-end.js';
import { fencedLineFlags } from '../../../shared/markdown/fences.js';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { extractTagOccurrences } from '../../../shared/tag-grammar.js';
import { changeTaskLine, readTaskLine, type TaskChange } from './task-line.js';

export interface TaskRecord extends SdkTaskRecord {
  /** Only when the note holds several tasks of this text and kind: the lines of all of them. */
  twinLines?: readonly number[];
}

const HEADING = /^#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/;

/** Every task of a note, in its order. `vaultId` is '' for a tab that belongs to no vault. */
export function scanTasks(path: string, content: string, vaultId: string): TaskRecord[] {
  const lines = content.split(/\r?\n/);
  const fenced = fencedLineFlags(lines);
  const tasks: TaskRecord[] = [];
  const twins = new Map<string, number[]>();
  let heading: string | null = null;
  let tags: (readonly string[])[] | undefined;
  lines.forEach((text, at) => {
    const title = fenced[at] ? undefined : HEADING.exec(text)?.[1];
    heading = title ?? heading;
    const task = fenced[at] || title !== undefined ? null : readTaskLine(text);
    if (task !== null) {
      tags ??= sectionTags(content);
      tasks.push({ path, vaultId, line: at + 1, ...task, heading, tags: tags[at]! });
      const key = `${task.kind} ${task.text}`;
      twins.set(key, twins.get(key) ?? []);
      twins.get(key)!.push(at + 1);
    }
  });
  for (const task of tasks) {
    const twinLines = twins.get(`${task.kind} ${task.text}`)!;
    if (twinLines.length > 1) {
      task.twinLines = twinLines;
    }
  }
  return tasks;
}

/**
 * For each line the tags of its section, as Search counts them. The frontmatter has none (ADR-0017); its lines stay,
 * empty.
 */
function sectionTags(content: string): (readonly string[])[] {
  const lines = ('\n'.repeat(frontmatterLineCount(content)) + content.slice(frontmatterEnd(content))).split(/\r?\n/);
  const fenced = fencedLineFlags(lines);
  const starts = lines.flatMap((text, at) => (at === 0 || (!fenced[at] && HEADING.test(text)) ? [at] : []));
  return starts.flatMap((from, nth) => {
    const section = lines.slice(from, starts[nth + 1]);
    const tags = extractTagOccurrences(section.join('\n')).map(({ tag }) => tag);
    return section.map(() => tags);
  });
}

/**
 * The line that holds the task now, or null when that is not certain. A task whose text only one line carries is
 * followed to it. Equal tasks cannot be told apart once one has moved: they count only while all of them stand where
 * they stood, under the same marks.
 */
function resolveTaskLine(content: string, task: TaskRecord): number | null {
  const same = scanTasks(task.path, content, task.vaultId).filter(
    ({ text, kind }) => text === task.text && kind === task.kind,
  );
  if (task.twinLines === undefined) {
    return same.length === 1 ? same[0]!.line : null;
  }
  const unmoved = same.map(({ line }) => line).join() === task.twinLines.join();
  const found = same.find(
    ({ line, heading, due, remind, priority }) =>
      line === task.line &&
      heading === task.heading &&
      due === task.due &&
      remind === (task.remind ?? null) &&
      priority === task.priority,
  );
  return unmoved && found !== undefined ? task.line : null;
}

/** `content` (LF) with the change on the line that holds the task now, or null when no line can be told to be it. */
export function changeTaskIn(
  content: string,
  task: TaskRecord,
  change: TaskChange,
): { readonly line: number; readonly content: string } | null {
  const line = resolveTaskLine(content, task);
  if (line === null) {
    return null;
  }
  const lines = content.split('\n');
  lines[line - 1] = changeTaskLine(lines[line - 1]!, change);
  return { line, content: lines.join('\n') };
}
