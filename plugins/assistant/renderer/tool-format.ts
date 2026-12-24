/**
 * How the assistant panel words what its own rows carry: a tool's name, a
 * `tasks_list` result's rows and filters (a call's arguments and its first
 * line: `shared/conversation/tool-text.ts`). Text in, text out -- no DOM, so it is tested directly.
 */
import type { SdkTaskRecord } from '../../../shared/plugin-api/renderer';

/** The `tasks_list` tool whose persisted result renders as a task block. */
export const TASKS_LIST_TOOL = 'tasks_list';

/** Parses one `tasks_list` tool result: JSON lines of records (+ a truncation note). */
export function parseTasksResult(content: string): {
  records: SdkTaskRecord[];
  truncated: number;
} {
  const records: SdkTaskRecord[] = [];
  let truncated = 0;
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record['text'] === 'string' && typeof record['path'] === 'string') {
          records.push(parsed as SdkTaskRecord);
        } else if (typeof record['truncated'] === 'number') {
          truncated = record['truncated'];
        }
      }
    } catch {
      // A stray line stays unparsed — the rows carry real data only.
    }
  }
  return { records, truncated };
}

/**
 * The filter chips one `tasks_list` call's arguments describe (57c):
 * `#tag`, quoted text terms, overdue, completed / done-included — rendered in the
 * block head so a filtered view explains itself. Unparseable args
 * (the `{"posthoc":true}` sentinel among them) yield no chips.
 */
export function taskFilterLabelParts(argsJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(argsJson || '{}');
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return [];
    }
    const args = parsed as Record<string, unknown>;
    const parts: string[] = [];
    if (typeof args['tag'] === 'string' && args['tag'].trim() !== '') {
      parts.push(`#${args['tag'].trim().replace(/^#/, '')}`);
    }
    if (typeof args['text'] === 'string' && args['text'].trim() !== '') {
      parts.push(`"${args['text'].trim()}"`);
    }
    if (args['overdue'] === true) {
      parts.push('overdue');
    }
    const since = args['completedSince'];
    const hasSince = typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since);
    if (args['status'] === 'done' || hasSince) {
      parts.push(hasSince ? `completed since ${since as string}` : 'completed');
    } else if (args['includeDone'] === true || args['status'] === 'all') {
      parts.push('done included');
    }
    return parts;
  } catch {
    return [];
  }
}
