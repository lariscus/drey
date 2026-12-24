/**
 * What a plugin reports about the workspaces of this device (SDK 1.223, ADR-0149): that something of its own runs in
 * one, or waits there for the user. The base draws it on the workspace's icon in the rail and in its menus, and knows
 * nothing about what it is. No report, no mark.
 */
export interface WorkspaceStateReport {
  /** Something runs there: a ring. The text is an optional detail for the tooltip, like `2 tickets`; '' = none. */
  readonly running?: string;
  /** Something waits there for the user: an orange dot, which stands before the ring. The text as above, like `1 question`. */
  readonly waiting?: string;
}

/** By workspace id, as `vault.listWorkspaces` of a plugin's main half names it. */
export type WorkspaceStateReports = Readonly<Record<string, WorkspaceStateReport>>;
