/**
 * Typed IPC contract between the Electron main process and the Angular
 * renderer, exposed via `contextBridge` (see electron/preload.ts).
 *
 * This file is imported by BOTH sides of the boundary -- main (which
 * implements it) and renderer (which consumes it) -- so a mismatch
 * between what main sends and what renderer expects is a compile error,
 * not a runtime surprise. See docs/09_architecture_decisions/0001-*.md.
 *
 * The definitions live in `shared/ipc/`, split by topic; this file is the
 * stable barrel every importer points at (the same shape as
 * `shared/app-config.ts` over `shared/config/`):
 *
 *   - `ipc/channels.ts` -- `IPC_CHANNELS`, the channel names
 *   - `ipc/app.ts`      -- window, exit prompt, Edit menu, logging, startup, config
 *   - `ipc/vault.ts`    -- vault registry, file tree, file IO, link-keeping renames
 *   - `ipc/notes.ts`    -- note save + conflict, drafts, daily notes, PDF export,
 *                          external files, note history, session backups
 *   - `ipc/llm.ts`      -- model list, connection test, debug log, streaming, cancel
 *   - `ipc/tags.ts`     -- tag vocabulary
 *   - `ipc/topic-page.ts` -- the topic page: a topic's entries and tasks, writing on
 *   - `ipc/spelling.ts` -- spellcheck
 *   - `ipc/plantuml.ts` -- PlantUML rendering through the installed jar (req-654c)
 *   - `ipc/budget.ts` -- the month budget per API key (req-871)
 *   - `ipc/service.ts` -- Drey Service: state, preferences, actions
 *   - `ipc/conversation.ts` -- a turn on a responder in main, its Stop and stream (req-878, ADR-0133)
 *   - `ipc/mcp.ts`      -- the MCP vault server, external tool servers
 *   - `ipc/plugins.ts`  -- plugin discovery, invoke / event, plugin packages
 *   - `ipc/updates.ts`  -- the GitHub-Releases update system (ADR-0074)
 *   - `ipc/review.ts`   -- a note's MRSF review sidecar (ADR-0113)
 *   - `ipc/workspace.ts` -- the workspaces: definitions, sources, switching (ADR-0116)
 *   - `ipc/clipboard.ts` -- the Files panel's copy as a file list on the system clipboard (req-765)
 *   - `ipc/dictation.ts` -- the OS's voice typing behind the microphone buttons (req-876)
 *   - `ipc/quick-capture.ts` -- the quick capture slip: a window, a preload and channels of its own
 *   - `ipc/live.ts`     -- the live home's builds: state, offer, switches (req-1012)
 *
 * Each topic file holds its payload types and its slice of the bridge
 * (`AppIpc`, `VaultIpc`, ...); `DreyApi` is their sum. A new channel goes
 * into the topic file it belongs to, never into this one.
 */
import type { AppIpc } from './ipc/app';
import type { ClipboardIpc } from './ipc/clipboard';
import type { DictationIpc } from './ipc/dictation';
import type { LiveIpc } from './ipc/live';
import type { LlmIpc } from './ipc/llm';
import type { McpIpc } from './ipc/mcp';
import type { BudgetIpc } from './ipc/budget';
import type { ServiceIpc } from './ipc/service';
import type { ConversationIpc } from './ipc/conversation';
import type { ChangeStepsIpc } from './ipc/change-steps';
import type { SkillsIpc } from './ipc/skills';
import type { AgentPluginsIpc } from './ipc/agent-plugins';
import type { MemoryIpc } from './ipc/memory';
import type { ProfilesIpc } from './ipc/profiles';
import type { NotesIpc } from './ipc/notes';
import type { OfferedPluginsIpc } from './ipc/offered-plugins';
import type { PluginProjectsIpc } from './ipc/plugin-projects';
import type { PluginsIpc } from './ipc/plugins';
import type { ReviewIpc } from './ipc/review';
import type { PlantUmlIpc } from './ipc/plantuml';
import type { SpellingIpc } from './ipc/spelling';
import type { TagsIpc } from './ipc/tags';
import type { TopicIpc } from './ipc/topic-page';
import type { UpdatesIpc } from './ipc/updates';
import type { VaultIpc } from './ipc/vault';
import type { WorkspaceIpc } from './ipc/workspace';

export * from './ipc/channels';
export * from './ipc/quick-capture';
export type * from './ipc/app';
export type * from './ipc/vault';
export type * from './ipc/notes';
export type * from './ipc/change-steps';
export type * from './ipc/skills';
export type * from './ipc/agent-plugins';
export type * from './ipc/memory';
export type * from './ipc/llm';
export type * from './ipc/profiles';
export type * from './ipc/tags';
export type * from './ipc/topic-page';
export type * from './ipc/spelling';
export type * from './ipc/plantuml';
export type * from './ipc/mcp';
export type * from './ipc/plugins';
export type * from './ipc/offered-plugins';
export type * from './ipc/plugin-projects';
export type * from './ipc/updates';
export type * from './ipc/review';
export type * from './ipc/workspace';
export type * from './ipc/clipboard';
export type * from './ipc/dictation';
export type * from './ipc/budget';
export type * from './ipc/service';
export type * from './ipc/conversation';
export type * from './ipc/live';

export type {
  PluginDescriptorForRenderer,
  PluginIpcEventPayload,
  PluginIpcInvokePayload,
} from './plugin-api/plugin-ipc';

export type { AppConfig, LlmEndpoint, CustomDictionary } from './app-config';
export type { LlmCapabilities, LlmDebugEntry } from './llm';

/** The API surface exposed on `window.dreyApi` by the preload script. */
export interface DreyApi
  extends
    AppIpc,
    VaultIpc,
    NotesIpc,
    ChangeStepsIpc,
    SkillsIpc,
    AgentPluginsIpc,
    MemoryIpc,
    ProfilesIpc,
    LlmIpc,
    TagsIpc,
    TopicIpc,
    SpellingIpc,
    PlantUmlIpc,
    McpIpc,
    PluginsIpc,
    OfferedPluginsIpc,
    PluginProjectsIpc,
    UpdatesIpc,
    ReviewIpc,
    WorkspaceIpc,
    ClipboardIpc,
    DictationIpc,
    BudgetIpc,
    ServiceIpc,
    ConversationIpc,
    LiveIpc {}

declare global {
  interface Window {
    dreyApi: DreyApi;
  }
}
