import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { MemoryPagePart, MemoryPageRef, MemoryPageReply, MemorySettled, MemoryWaiting, MemoryWaitingRef } from '../../shared/ipc/memory';
import type { MemoryPage } from '../memory';

/** The Memory page of the settings. */
export function registerMemoryHandlers({ memoryPage }: { readonly memoryPage: MemoryPage }): void {
  ipcMain.handle(IPC_CHANNELS.memoryList, (): Promise<readonly MemoryPagePart[]> => memoryPage.list());
  ipcMain.handle(IPC_CHANNELS.memoryChange, (_event, line: MemoryPageRef, words: { readonly title?: string; readonly text: string }): Promise<MemoryPageReply> => memoryPage.change(line, words));
  ipcMain.handle(IPC_CHANNELS.memoryDelete, (_event, line: MemoryPageRef): Promise<MemoryPageReply> => memoryPage.remove(line));
  ipcMain.handle(IPC_CHANNELS.memoryRestore, (_event, line: MemoryPageRef): Promise<MemoryPageReply> => memoryPage.restore(line));
  ipcMain.handle(IPC_CHANNELS.memoryWaiting, (): Promise<readonly MemoryWaiting[]> => memoryPage.waiting());
  ipcMain.handle(IPC_CHANNELS.memorySettle, (_event, line: MemoryWaitingRef, keep: boolean): Promise<MemorySettled> => memoryPage.settle(line, keep));
}
