import { ipcMain } from 'electron';
import type { ChangeStep, StepRange } from '../../shared/change-steps';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { AcceptOutcome, AcceptRequest, ChangeStepsAt, UndoOutcome, UndoRequest } from '../../shared/ipc/change-steps';
import type { ChangeSteps } from '../change-steps/change-steps';

export interface ChangeStepsHandlerDeps {
  readonly changeSteps: ChangeSteps;
}

/** The steps of a note for the window: read them, take one back, or let the change stay. */
export function registerChangeStepsHandlers({ changeSteps }: ChangeStepsHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.changeStepsList, (_event, at: ChangeStepsAt): Promise<readonly ChangeStep[]> => changeSteps.list(at));
  ipcMain.handle(IPC_CHANNELS.changeStepsFind, (_event, stepId: string): Promise<ChangeStepsAt | null> => changeSteps.find(stepId));
  ipcMain.handle(IPC_CHANNELS.changeStepsUndo, (_event, request: UndoRequest): Promise<UndoOutcome> => changeSteps.undo(request));
  ipcMain.handle(IPC_CHANNELS.changeStepsAccept, (_event, request: AcceptRequest): Promise<AcceptOutcome> => changeSteps.accept(request));
  ipcMain.handle(IPC_CHANNELS.changeStepsFinish, (_event, at: ChangeStepsAt, range: StepRange): Promise<void> => changeSteps.finish(at, range));
}
