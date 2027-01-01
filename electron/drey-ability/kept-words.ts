/** Words of a private chat in a new workspace's *About* would reach every model that works there. Prompt text. */
export const notFromPrivate = (field: string): string => `this chat read something private, and every model that works in the new workspace reads \`${field}\`. Call again without it; he can write it in Settings, Workspace.`;
