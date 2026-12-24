/**
 * Sample data of a made-up part: what the window shows in a plain browser and
 * in specs, where no preload bridge exists. Times are built relative to the
 * clock so the "4 min quiet" style spans read right.
 */
import type {
  LogLine,
  ServiceSnapshot,
  SessionRun,
  StreamEvent,
} from '../../../../../shared/service-window/contract';

function today(time: string): string {
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${time}`;
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

/** The part the sample sessions belong to. */
const PART = 'summaries';

export function demoSnapshot(): ServiceSnapshot {
  return {
    running: true,
    pid: 18240,
    startedAt: today('08:12:00'),
    components: [
      { id: 'index', label: 'Index', detail: '127.0.0.1:52114 · folder Notes', state: 'running', actions: ['restart'], log: true },
      { id: 'summaries', label: 'Summaries', detail: '2 sessions live', state: 'running', actions: ['restart', 'stop'], log: true },
      { id: 'reader', label: 'Reader', detail: '', state: 'running', actions: [], log: false },
      { id: 'mail', label: 'Mail', detail: 'off', state: 'stopped', actions: ['start'], log: true },
    ],
    failedParts: [],
    liveRuns: 2,
    blocks: [
      {
        title: 'Models',
        rows: [
          { label: 'Model A', text: '62 % · resets Mon 09:00', places: { busy: 1, total: 2, words: '1 of 2 busy' }, percent: 62, mark: { text: 'measured', tone: 'good' } },
          { label: 'Model B', text: '31 %', places: { busy: 0, total: 1, words: '0 of 1 busy' }, percent: 31, mark: { text: 'measured', tone: 'good' } },
          { label: 'Model C', text: '70 %', places: { busy: 1, total: 3, words: '1 of 3 busy' }, percent: 70, mark: { text: 'estimated', tone: 'warn' } },
          { label: 'Model D', text: 'nothing yet', places: { busy: 0, total: 2, words: '0 of 2 busy' }, percent: null, mark: { text: 'counted', tone: 'plain' } },
        ],
      },
      { title: 'Folders', rows: [{ label: 'Fresh', text: '3 of 4' }, { label: 'Waiting', text: 'none' }] },
    ],
    sessions: { [PART]: { counted: '{count} at night', note: 'Messages you send here are kept with the summary.' } },
    model: { reachable: false, name: 'LM Studio', lastSeen: today('07:40:00') },
    autostart: true,
  };
}

function baseRun(id: string): Omit<SessionRun, 'title' | 'folder'> {
  return {
    part: PART,
    key: `${PART}/${id}`,
    id,
    provider: 'claude-code',
    model: 'sonnet',
    state: 'running',
    pid: 19877,
    startedAt: today('08:33:09'),
    endedAt: null,
    lastActivity: minutesAgo(1),
    sessionRef: null,
    tokensIn: 0,
    cacheReadTokens: 0,
    tokensOut: 0,
    callTokens: null,
    contextTokens: null,
    turn: 'idle',
    turns: null,
    held: false,
    counted: true,
    tags: ['asked by you'],
    facts: [{ label: 'Paid by', value: '' }],
    process: [{ label: 'Asked by', value: 'you' }],
  };
}

function endedRun(index: number): SessionRun {
  return {
    ...baseRun(`S-20261107T08${10 + index}-e${index}00`),
    title: `Week ${40 + index} · summary`,
    folder: `C:\\Notes\\Week ${40 + index}`,
    state: index === 5 ? 'failed' : index === 3 ? 'stopped' : 'done',
    pid: null,
    endedAt: today('08:20:00'),
    turns: 4,
  };
}

/** The key of the live session that has a stream and an instruction. */
export const DEMO_SESSION = `${PART}/S-20261101T1000-nut1`;

export function demoRuns(): readonly SessionRun[] {
  const quiet: SessionRun = {
    ...baseRun('S-20261107T0814-7f1a'),
    title: 'Week 45 · check',
    provider: 'opencode',
    model: 'qwen3-coder',
    pid: 19410,
    startedAt: today('08:14:11'),
    lastActivity: minutesAgo(9),
    turns: 6,
    folder: 'C:\\Notes\\Week 45',
  };
  const busy: SessionRun = {
    ...baseRun('S-20261101T1000-nut1'),
    title: 'Week 44 · summary',
    lastActivity: minutesAgo(0),
    sessionRef: 'e4b9a7d3c02e71c0',
    tokensIn: 112_000,
    cacheReadTokens: 98_000,
    tokensOut: 4_100,
    turn: 'busy',
    turns: 3,
    folder: 'C:\\Notes\\Week 44',
    facts: [{ label: 'Paid by', value: 'Model A' }],
  };
  return [quiet, busy, ...Array.from({ length: 7 }, (_, index) => endedRun(index))];
}

export function demoStream(): readonly StreamEvent[] {
  const at = (time: string): string => today(time);
  return [
    { ts: at('08:33:09'), kind: 'note', text: 'init · cwd C:\\Notes\\Week 44 · tools: Read, Edit, Bash, mcp__drey__vault_read, mcp__drey__vault_search …' },
    { ts: at('08:33:10'), kind: 'note', text: 'you › [instruction, 9.8k tokens, open under Instruction]' },
    { ts: at('08:33:31'), kind: 'text', text: 'I will start with the notes of Monday …' },
    { ts: at('08:33:32'), kind: 'tool', tool: 'Read', detail: 'ok', text: 'Read Monday.md → 212 lines' },
    { ts: at('08:33:40'), kind: 'tool', tool: 'mcp__drey__vault_search', detail: 'ok', text: 'mcp__drey__vault_search {"query":"offer","vault":"notes"} → 3 hits' },
    { ts: at('08:33:41'), kind: 'tool', tool: 'mcp__drey__vault_write', detail: 'failed', text: 'mcp__drey__vault_write → Error: may not write vault "notes" (allowed: read)' },
    { ts: at('08:34:02'), kind: 'tool', tool: 'Edit', detail: 'ok', text: 'Edit Week 44.md (+18 −0)' },
    { ts: at('08:34:55'), kind: 'tool', tool: 'Bash', detail: 'ok', text: 'Bash node words.mjs "Week 44.md" → 412' },
    { ts: at('08:35:10'), kind: 'text', text: 'Monday is in; now Tuesday.' },
    { ts: at('08:35:11'), kind: 'usage', turnUsage: { input: 41_000, cacheRead: 38_000, output: 1_400 } },
  ];
}

export const DEMO_INSTRUCTION = ['Sum the notes of week 44 up in one page.', '', 'Change no note but the summary.'].join('\n');

export function demoLog(): readonly LogLine[] {
  const line = (time: string, message: string, level: LogLine['level'] = 'info', component = 'summaries'): LogLine => ({ at: today(time), level, component, message });
  return [
    line('08:12:03', 'summaries up, home C:\\Users\\me\\.drey-engine'),
    line('08:12:04', 'index read, 412 notes', 'info', 'index'),
    line('08:14:11', 'session S-…7f1a starts: Week 45 · check · opencode/qwen3-coder'),
    line('08:14:12', 'mcp: token minted, vault read-only', 'info', 'service'),
    line('08:21:40', 'session S-…7f1a turn 6 · 38k in (34k cached) · 1.2k out'),
    line('08:26:02', 'session S-…7f1a no output for 9 min', 'warn'),
    line('08:33:09', 'session S-…c02e starts: Week 44 · summary'),
    line('08:33:10', 'mcp: vault_write refused (allowed: read)', 'error', 'service'),
    line('08:36:40', '2 of 5 places taken'),
  ];
}
