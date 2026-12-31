/**
 * Chat note text → its frontmatter and turns (ADR-0048). Never throws: malformed pieces degrade.
 */
import { parsePages } from './page-meta';
import { parseLessons } from './chat-lesson.js';
import { parseSkills } from './chat-skill.js';
import { parseNews } from './chat-news.js';
import { parseAnswers, parseQuestions } from './chat-question.js';
import { normalizeEol, readChatNoteFrontmatter } from './frontmatter.js';
import { isAttachmentLine, parseContextLine, parseToolLine, parseUsage, parseView } from './lines.js';
import {
  CONTEXT_FENCE_TAG,
  THINKING_FENCE_TAG,
  TOOL_FENCE_TAG,
  type ChatContextEntry,
  type ChatContextStatus,
  type ChatNoteAttachment,
  type ChatNoteTurn,
  type ChatNoteView,
  type ChatSelectionMeta,
  type ChatToolEntry,
  type ChatTurnMeta,
} from './types.js';
import { frontmatterEnd } from '../../frontmatter-end';
import { turnHeading } from './speaker.js';

/** `<!-- drey: {"durationMs":8123,"model":"glm-4.7"} -->` directly under a heading. */
const META = /^<!--\s*drey:\s*({.*})\s*-->$/;

/**
 * Parses a chat note into its frontmatter and turns. Never throws: a file
 * without any turn heading yields an empty turn list (still a valid,
 * brand-new chat), malformed tool lines and meta comments are dropped,
 * and an unparseable attachment block stays prose.
 */
export function parseChatNote(noteText: string): ChatNoteView {
  const normalized = normalizeEol(noteText);
  const frontmatter = readChatNoteFrontmatter(normalized);

  // Body = after the closing frontmatter fence (or the whole text).
  // `bodyStart` keeps turn offsets ABSOLUTE in the note text so
  // `truncateFrom` / `appendEditOutcome` can slice the raw string.
  const bodyStart = frontmatterEnd(normalized);
  const body = normalized.slice(bodyStart);

  const lines = body.split('\n');
  const turns: ChatNoteTurn[] = [];
  let current: { turn: ChatNoteTurn; raw: string[] } | null = null;

  const finish = (): void => {
    if (!current) {
      return;
    }
    const { turn, raw } = current;
    // Fences: ```drey-tool (calls/results/edits), ````drey-thinking (the
    // model's own reasoning, req-371) and ```drey-context (retrieved-vault
    // citations) — content lines parsed in order.
    const tool: ChatToolEntry[] = [];
    const context: ChatContextEntry[] = [];
    const thinkingLines: string[] = [];
    let fence: { kind: 'tool' | 'context' | 'thinking'; ticks: number } | null = null;
    const textLines: string[] = [];
    for (const line of raw) {
      const trimmed = line.trim();
      if (fence === null && trimmed === '```' + TOOL_FENCE_TAG) {
        fence = { kind: 'tool', ticks: 3 };
        continue;
      }
      if (fence === null && trimmed === '```' + CONTEXT_FENCE_TAG) {
        fence = { kind: 'context', ticks: 3 };
        continue;
      }
      if (fence === null) {
        const open = /^(`{3,})drey-thinking[ \t]*$/.exec(trimmed);
        if (open !== null) {
          fence = { kind: 'thinking', ticks: open[1].length };
          continue;
        }
      }
      if (fence !== null && /^`{3,}$/.test(trimmed) && trimmed.length >= fence.ticks) {
        fence = null;
        continue;
      }
      if (fence !== null && fence.kind === 'thinking') {
        thinkingLines.push(line);
        continue;
      }
      if (fence !== null && fence.kind === 'tool') {
        const entry = parseToolLine(line);
        if (entry) {
          tool.push(entry);
        }
        continue;
      }
      if (fence !== null && fence.kind === 'context') {
        const entry = parseContextLine(line);
        if (entry && 'kind' in entry) {
          if (turn.contextStatus === null) {
            turn.contextStatus = entry; // first status line wins; we write one
          }
        } else if (entry) {
          context.push(entry);
        }
        continue;
      }
      if (META.test(trimmed)) {
        continue; // meta handled below
      }
      textLines.push(line);
    }
    turn.tool = tool;
    turn.context = context;
    if (thinkingLines.length > 0) {
      turn.thinking = thinkingLines.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
    }

    // Meta comment (first ```<!-- drey: … -->``` in the raw segment).
    let attachmentVaults: Readonly<Record<string, string>> = {};
    let nothingAttached = false;
    for (const line of raw) {
      const match = META.exec(line.trim());
      if (match) {
        try {
          const meta = JSON.parse(match[1]) as Record<string, unknown>;
          if (typeof meta['durationMs'] === 'number') {
            turn.meta.durationMs = meta['durationMs'];
          }
          for (const key of ['thinkingMs', 'toolsMs'] as const) {
            const value = meta[key];
            if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
              turn.meta[key] = value;
            }
          }
          if (typeof meta['model'] === 'string') {
            turn.meta.model = meta['model'];
          }
          if (typeof meta['profile'] === 'string') {
            turn.meta.profile = meta['profile'];
          }
          if (meta['localOnly'] === true) {
            turn.meta.localOnly = true;
          }
          if (meta['truncated'] === true) {
            turn.meta.truncated = true;
          }
          if (meta['contextFull'] === true) {
            turn.meta.contextFull = true;
          }
          const usage = parseUsage(meta['usage']);
          if (usage !== undefined) {
            turn.meta.usage = usage;
          }
          const view = parseView(meta['view']);
          if (view !== undefined) {
            turn.meta.view = view;
          }
          const build = meta['build'] as { ticket?: unknown; note?: unknown } | undefined;
          if (build !== null && typeof build === 'object' && typeof build.ticket === 'string' && build.ticket !== '') {
            turn.meta.build = { ticket: build.ticket, ...(typeof build.note === 'string' && build.note !== '' ? { note: build.note } : {}) };
          }
          // req-810: the questions a turn asked on cards, and the answers a turn gave from them.
          const questions = parseQuestions(meta['questions']);
          if (questions !== undefined) {
            turn.meta.questions = questions;
          }
          if (meta['needsWeb'] === true) {
            turn.meta.needsWeb = true;
          }
          const pages = parsePages(meta['pages']);
          if (pages !== undefined) {
            turn.meta.pages = pages;
          }
          if (meta['roundsUsedUp'] === true) {
            turn.meta.roundsUsedUp = true;
          }
          if (typeof meta['brokeOff'] === 'string') {
            turn.meta.brokeOff = meta['brokeOff'];
          }
          const answers = parseAnswers(meta['answers']);
          if (answers !== undefined) {
            turn.meta.answers = answers;
          }
          const lessons = parseLessons(meta['lessons']);
          if (lessons !== undefined) {
            turn.meta.lessons = lessons;
          }
          const skills = parseSkills(meta['skills']);
          if (skills !== undefined) {
            turn.meta.skills = skills;
          }
          const news = parseNews(meta['news']);
          if (news !== undefined) {
            turn.meta.news = news;
          }
          if (typeof meta['back'] === 'string' && meta['back'] !== '') {
            turn.meta.back = meta['back'];
          }
          attachmentVaults = parseAttachmentVaults(meta['attachmentVaults']);
          nothingAttached = meta['attached'] === 0;
          const selection = parseSelection(meta['selection']);
          if (selection !== undefined) {
            turn.meta.selection = selection;
          }
          if (meta['typed'] === true || typeof meta['typed'] === 'string') {
            turn.meta.typed = meta['typed'];
          }
          if (meta['away'] === true) {
            turn.meta.away = true;
          }
        } catch {
          // Hand-mangled meta — ignore.
        }
        break;
      }
      if (line.trim() !== '') {
        break; // only the lines directly under the heading count
      }
    }

    // Attachment block: trailing run of link-only lines on USER turns,
    // preceded by a blank line (or the whole segment). Trailing blank
    // lines are skipped first, then the link run is scanned backwards.
    // `"attached":0`: he attached nothing, and the links are his words.
    if (turn.role === 'user' && !nothingAttached) {
      let end = textLines.length;
      while (end > 0 && textLines[end - 1].trim() === '') {
        end--;
      }
      let cut = end;
      let allLinks = end > 0;
      while (cut > 0 && textLines[cut - 1].trim() !== '') {
        if (!isAttachmentLine(textLines[cut - 1])) {
          allLinks = false;
          break;
        }
        cut--;
      }
      const hasBlankBefore = cut === 0 || textLines[cut - 1].trim() === '';
      if (allLinks && cut < end && hasBlankBefore) {
        turn.attachments = textLines
          .slice(cut, end)
          .map((line) => isAttachmentLine(line))
          .filter((a): a is ChatNoteAttachment => a !== null)
          .map((a) => (attachmentVaults[a.path] === undefined ? a : { ...a, vaultId: attachmentVaults[a.path] }));
        textLines.length = cut;
      }
    }

    turn.text = textLines.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
    turns.push(turn);
    current = null;
  };

  let offset = 0;
  for (const [index, line] of lines.entries()) {
    const heading = turnHeading(line, lines[index + 1]);
    if (heading !== null) {
      finish();
      const turn: ChatNoteTurn = {
        role: heading.role,
        at: heading.at,
        meta: {},
        text: '',
        attachments: [],
        tool: [],
        context: [],
        contextStatus: null,
        start: bodyStart + offset,
      };
      current = { turn, raw: [] };
    } else if (current) {
      current.raw.push(line);
    }
    offset += line.length + 1;
  }
  finish();

  return { frontmatter, turns };
}

/** Milestone 937 (H-a): a selection record; strings only, anything else is dropped. */
/** ADR-0141: the meta's `attachmentVaults` (path → vault id); malformed entries dropped. */
function parseAttachmentVaults(raw: unknown): Readonly<Record<string, string>> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));
}

function parseSelection(raw: unknown): ChatSelectionMeta | 'none' | undefined {
  if (raw === 'none') {
    return 'none';
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const { path, vault } = raw as { path?: unknown; vault?: unknown };
  return { ...(typeof path === 'string' && path !== '' ? { path } : {}), ...(typeof vault === 'string' && vault !== '' ? { vault } : {}) };
}
