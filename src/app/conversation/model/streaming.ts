import type { RunningTool, StreamingTurn, TurnStep } from '../../../../shared/conversation';

/** The running tools after one step of the tool loop. */
export function applyToolStep(tools: readonly RunningTool[], step: TurnStep): readonly RunningTool[] {
  if (step.phase === 'start') {
    return [...tools, { id: step.id, name: step.name, argsJson: step.argsJson, state: 'running' }];
  }
  const change = step.phase === 'page' ? { page: step.page } : step.phase === 'picture' ? { picture: step.picture } : { state: step.ok === false ? ('failed' as const) : ('done' as const) };
  // The last running call with this id: a model may reuse an id across rounds.
  const index = tools.map((tool) => tool.id === step.id && tool.state === 'running').lastIndexOf(true);
  return tools.map((tool, i) => (i === index ? { ...tool, ...change } : tool));
}

/** Deltas come per token; the view is told at most this often (ms). */
const TELL_EVERY = 100;

/** The stream of the one turn that runs: what its sink is told, and who is told of it. */
export class TurnStream {
  private turn: StreamingTurn | null = null;
  private lastTold = 0;

  constructor(private readonly changed: () => void) {}

  current(): StreamingTurn | null {
    return this.turn;
  }

  /** The sink of the turn `taskId`; what a turn that ended still sends is dropped. */
  begin(taskId: string): { delta(text: string): void; reasoning(text: string): void; step(step: TurnStep): void } {
    this.turn = { taskId, text: '', reasoning: '', tools: [] };
    const on = (change: (turn: StreamingTurn) => StreamingTurn, tell: () => void): void => {
      if (this.turn?.taskId === taskId) {
        this.turn = change(this.turn);
        tell();
      }
    };
    return {
      delta: (text) => on((turn) => ({ ...turn, text: turn.text + text }), () => this.tellSoon()),
      reasoning: (text) => on((turn) => ({ ...turn, reasoning: turn.reasoning + text }), () => this.tellSoon()),
      step: (step) => on((turn) => ({ ...turn, tools: applyToolStep(turn.tools, step) }), this.changed),
    };
  }

  end(): void {
    this.turn = null;
  }

  private tellSoon(): void {
    const now = Date.now();
    if (now - this.lastTold >= TELL_EVERY) {
      this.lastTold = now;
      this.changed();
    }
  }
}
