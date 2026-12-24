import { Injectable, inject } from '@angular/core';
import { LogService } from './log.service';

/** Whether the window may start over; false keeps it as it is. */
export type LeaveGuard = () => Promise<boolean>;

/** The plugins asked before the window starts over on another workspace: it ends what they hold (a running terminal). */
@Injectable({ providedIn: 'root' })
export class LeaveGuardService {
  private readonly log = inject(LogService);
  private readonly guards = new Set<LeaveGuard>();

  register(guard: LeaveGuard): () => void {
    this.guards.add(guard);
    return () => void this.guards.delete(guard);
  }

  /** Asks one after the other; the first no is the answer. A guard that fails holds nothing up. */
  async mayLeave(): Promise<boolean> {
    for (const guard of [...this.guards]) {
      try {
        if (!(await guard())) {
          return false;
        }
      } catch (error) {
        this.log.record('error', `a question before leaving the workspace failed: ${String(error)}`);
      }
    }
    return true;
  }
}
