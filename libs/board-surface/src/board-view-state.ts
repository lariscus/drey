/**
 * What the owner chose on a board, kept as view state per board (never repo state): each lane's fold and its sort.
 * An empty lane stands folded and a lane with cards open until the owner says otherwise (req-872, moved here from
 * the tickets plugin's `board-columns.ts`); his choice wins over the default, so an empty lane he never touched
 * opens by itself once a card arrives.
 */

type FoldChoice = 'open' | 'folded';

interface LaneChoice {
  fold?: FoldChoice;
  sort?: string;
}

export interface BoardViewState {
  /** Whether a lane stands folded: the owner's choice, else folded exactly when `foldedByDefault`. */
  isFolded(lane: string, foldedByDefault: boolean): boolean;
  setFolded(lane: string, folded: boolean): void;
  /** The sort the owner picked for a lane; undefined = never picked. */
  sortOf(lane: string): string | undefined;
  setSort(lane: string, sort: string): void;
}

/** The storage key of one board's choices. */
export const viewStateKey = (board: string): string => `drey.board.${board}`;

function readChoices(storage: Storage | null, key: string): Map<string, LaneChoice> {
  const out = new Map<string, LaneChoice>();
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return out;
    }
    for (const [lane, raw] of Object.entries(parsed as Record<string, unknown>)) {
      if (raw === null || typeof raw !== 'object') {
        continue;
      }
      const { fold, sort } = raw as Record<string, unknown>;
      const choice: LaneChoice = {};
      if (fold === 'open' || fold === 'folded') {
        choice.fold = fold;
      }
      if (typeof sort === 'string') {
        choice.sort = sort;
      }
      out.set(lane, choice);
    }
  } catch {
    // A broken entry reads as no choice at all.
  }
  return out;
}

export function createBoardViewState(storage: Storage | null, board: string): BoardViewState {
  const key = viewStateKey(board);
  const choices = readChoices(storage, key);
  const write = (lane: string, change: LaneChoice): void => {
    choices.set(lane, { ...choices.get(lane), ...change });
    try {
      storage?.setItem(key, JSON.stringify(Object.fromEntries(choices)));
    } catch {
      // A blocked storage keeps the choice for this session only.
    }
  };
  return {
    isFolded: (lane, foldedByDefault) => {
      const fold = choices.get(lane)?.fold;
      return fold === undefined ? foldedByDefault : fold === 'folded';
    },
    setFolded: (lane, folded) => write(lane, { fold: folded ? 'folded' : 'open' }),
    sortOf: (lane) => choices.get(lane)?.sort,
    setSort: (lane, sort) => write(lane, { sort }),
  };
}
