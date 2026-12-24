/**
 * What a board keeps for the window's life but not across restarts: where each lane stands scrolled (D-213, moved
 * here from the tickets plugin's `scroll-memory.ts`), the text of each lane's filter and which filter fields stand
 * open. A view's DOM is built anew whenever its tab or panel is mounted again, so these cannot live in the DOM: the
 * host keeps one memory per board id and hands it to every board of that id.
 */

export interface BoardMemory {
  /** Each lane's scroll offset from the top. */
  readonly scroll: Map<string, number>;
  /** The board's own sideways offset (D-213: a wide board scrolls between its lanes). */
  left: number;
  /** Each lane's filter text; absent = none. */
  readonly filters: Map<string, string>;
  /** The lanes whose filter field stands open. */
  readonly filterOpen: Set<string>;
}

export interface BoardMemories {
  /** The memory of one board id, made on first use. */
  of(board: string): BoardMemory;
}

export function createBoardMemory(): BoardMemory {
  return { scroll: new Map(), left: 0, filters: new Map(), filterOpen: new Set() };
}

export function createBoardMemories(): BoardMemories {
  const boards = new Map<string, BoardMemory>();
  return {
    of: (board) => {
      let memory = boards.get(board);
      if (memory === undefined) {
        memory = createBoardMemory();
        boards.set(board, memory);
      }
      return memory;
    },
  };
}
