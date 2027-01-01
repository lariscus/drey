/**
 * IPC contract, the packages the owner agreed to (ADR-0204): folders in the Agent Plugins form, sources on GitHub, and
 * skills that Drey's own plugins bring, given to Pia (`shared/ipc-api.ts` is the barrel). His agreement is here and nowhere else: neither a tool nor the plugin SDK has one.
 */
import type { PackageContent, PackageFinding } from '../agent-plugins';
import type { ToolApprovalMode } from '../config/schema';

/** What lies at a place now, for the owner to look at before he agrees. `folder`: the place, a folder on the disk unless the content has an `origin`. */
export interface AgentPluginLook {
  readonly folder: string;
  readonly content: PackageContent;
  /** What of it Drey does not use, and why. */
  readonly findings: readonly PackageFinding[];
  /** Names exactly this content. The agreement hands it back. */
  readonly seen: string;
  /** The folder with text from others it lies in; absent: in none. */
  readonly foreign?: string;
}

/** What he agreed to, which is what is in force. */
export interface AgentPluginAgreed extends PackageContent {
  readonly folder: string;
  readonly agreedAt: number;
  readonly enabled: boolean;
  /** The skills, by their paths, that Pia does not take by herself. */
  readonly off?: readonly string[];
  /** Per server: whether a call is asked for first, and its id among the tool servers. */
  readonly approvals: readonly { readonly server: string; readonly id: string; readonly approval: ToolApprovalMode }[];
}

export interface AgentPluginView {
  readonly agreed: AgentPluginAgreed;
  /** `reading`: the folder has not answered yet; {@link AgentPluginsIpc.onAgentPluginsChanged} tells when. `same`: the folder holds what he agreed to. `changed`: something else by now, which `look` shows. `unread`: it cannot be read, or is no such package any more. */
  readonly now: { readonly kind: 'reading' } | { readonly kind: 'same'; readonly look: AgentPluginLook } | { readonly kind: 'changed'; readonly look: AgentPluginLook } | { readonly kind: 'unread'; readonly finding: PackageFinding };
}

export type AgentPluginPick = { readonly kind: 'cancelled' } | { readonly kind: 'look'; readonly look: AgentPluginLook } | { readonly kind: 'refused'; readonly finding: PackageFinding };

export type AgentPluginOutcome =
  | { readonly kind: 'done' }
  /** The folder does not hold what he looked at: nothing was agreed. `look`: what it holds now. */
  | { readonly kind: 'changed'; readonly look: AgentPluginLook }
  /** A package of this name is connected from another folder. */
  | { readonly kind: 'same-name'; readonly folder: string }
  /** Neither picked by him in this session nor connected already. */
  | { readonly kind: 'not-picked' }
  | { readonly kind: 'refused'; readonly finding: PackageFinding };

export interface AgentPluginsIpc {
  /** The system's folder dialog, then what the folder holds. */
  pickAgentPlugin(title: string): Promise<AgentPluginPick>;
  /** What lies at the address on GitHub he typed; or the skill at the place of a plugin that brings it. */
  lookAtSkills(at: string): Promise<AgentPluginPick>;
  /** Asks GitHub for what came after the versions he agreed to; {@link AgentPluginsIpc.onAgentPluginsChanged} tells when there is some. */
  askForSkillNews(): Promise<void>;
  listAgentPlugins(): Promise<readonly AgentPluginView[]>;
  /** The owner's agreement to what `seen` names, for a new folder and for a changed one. */
  agreeToAgentPlugin(folder: string, seen: string): Promise<AgentPluginOutcome>;
  setAgentPluginEnabled(name: string, enabled: boolean): Promise<void>;
  setAgentPluginApproval(name: string, server: string, approval: ToolApprovalMode): Promise<void>;
  /** Takes the package out of Drey; its folder is not touched. */
  removeAgentPlugin(name: string): Promise<void>;
  /** Returns the unsubscribe. */
  onAgentPluginsChanged(listener: () => void): () => void;
}
