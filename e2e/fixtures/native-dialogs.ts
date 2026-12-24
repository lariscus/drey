import { expect, type ElectronApplication } from '@playwright/test';

/**
 * req-725: opening a ticket document raises no native dialog (the old "Add the ticket
 * checkout as a vault?" question is gone). From this call on every `showMessageBox` of
 * main is recorded and answered *Cancel* (the last button), so a stray question can
 * never stand in front of the owner waiting for a click, nor register anything.
 */
export async function recordNativeMessageBoxes(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ dialog }) => {
    const calls: string[] = [];
    (globalThis as unknown as { nativeMessageBoxes: string[] }).nativeMessageBoxes = calls;
    dialog.showMessageBox = ((...args: unknown[]) => {
      const options = (args.length > 1 ? args[1] : args[0]) as { message?: string; buttons?: string[] } | undefined;
      calls.push(options?.message ?? '');
      const last = Math.max(0, (options?.buttons?.length ?? 1) - 1);
      return Promise.resolve({ response: last, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });
}

/** Fails when a native message box was raised since {@link recordNativeMessageBoxes}. */
export async function expectNoNativeMessageBox(electronApp: ElectronApplication): Promise<void> {
  const raised = await electronApp.evaluate(() => (globalThis as unknown as { nativeMessageBoxes?: string[] }).nativeMessageBoxes ?? []);
  expect(raised).toEqual([]);
}
