import type { SdkTaskRecord } from '../../shared/plugin-api';
import type { SearchableSection } from '../../shared/section-search';
import { extractInlineTags } from '../../shared/tag-grammar';

const OPEN_BOX = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[ \][ \t]/;
const ONLY_TAGS = /^[ \t]*#[^\s#]+(?:[ \t]+#[^\s#]+)*[ \t]*$/;

/** What the page shows of a section, and whether open tasks were taken out of it. */
export interface EntryText {
  readonly text: string;
  readonly tasksMoved: boolean;
}

/** `tasks`: the open tasks of the note that the page lists above the entries. */
export function entryText(section: SearchableSection, bodyLine: number, topic: string, tasks: readonly SdkTaskRecord[]): EntryText {
  const first = section.textLine ?? section.line + 1;
  const lines = section.text.split('\n').map((text, i) => ({ text, line: first + i }));
  const body = lines.filter(({ line }) => line >= bodyLine);
  const kept = body.filter(({ text, line }, i) => !isListedTask(text, line, tasks) || hasOwnText(body.map((l) => l.text), i));
  const shown = withoutClosingTopic(trimmed(kept.map(({ text }) => text)), topic);
  return { text: shown.join('\n'), tasksMoved: kept.length < body.length };
}

/** The task's record may be older than the text, so the line must also read like it. */
function isListedTask(text: string, line: number, tasks: readonly SdkTaskRecord[]): boolean {
  return tasks.some((task) => task.line === line && text.includes(task.text) && (task.kind === 'tag' || OPEN_BOX.test(text)));
}

/** A task with lines of its own below it stays in the entry: they would hang in the air. */
function hasOwnText(lines: readonly string[], at: number): boolean {
  const next = lines.slice(at + 1).find((line) => line.trim() !== '');
  return next !== undefined && indentOf(next) > indentOf(lines[at]!);
}

function indentOf(line: string): number {
  return line.replace(/\t/g, '    ').search(/\S|$/);
}

/** Without the topic in a last line of nothing but tags: the page's title says it. Other topics there stay. */
function withoutClosingTopic(lines: readonly string[], topic: string): readonly string[] {
  const last = lines[lines.length - 1];
  if (last === undefined || !ONLY_TAGS.test(last) || !extractInlineTags(last).includes(topic)) {
    return lines;
  }
  const others = last.trim().split(/\s+/).filter((tag) => tag.toLowerCase() !== `#${topic}`);
  return trimmed([...lines.slice(0, -1), others.join(' ')]);
}

function trimmed(lines: readonly string[]): readonly string[] {
  const isText = (line: string): boolean => line.trim() !== '';
  const from = lines.findIndex(isText);
  return from < 0 ? [] : lines.slice(from, lines.length - [...lines].reverse().findIndex(isText));
}
