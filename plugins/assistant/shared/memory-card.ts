/** What the window and main say to each other about a line of the memory under an answer. */
export const MEMORY_IPC = { undo: 'memory:undo', keep: 'memory:keep', both: 'memory:both', discard: 'memory:discard' } as const;

export interface MemoryRowRef {
  readonly chat: string;
  readonly id: string;
}

/** `settled`: the note says the new state. `gone`: it was settled or changed somewhere else. `failed`: nothing was changed, and why. */
export type MemoryPressed = { readonly kind: 'settled' | 'gone' } | { readonly kind: 'failed'; readonly error: string };
