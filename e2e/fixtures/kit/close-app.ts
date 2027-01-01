import { test, type ElectronApplication } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { stopEngineOf, stopTerminalsOf } from './launch-home';

/**
 * Waits for `app.close()` and ends the service the launch started meanwhile. On Windows the detached service
 * inherits the app's stdio pipes, and Playwright's close waits for the app's output to end: a service that
 * started after the first `stopEngineOf` (a test that ended within the first seconds, before `service.lock`
 * was written) held every such teardown for the whole test budget (D-300). The lock has no
 * event to wait for, so it is looked at every quarter second until the close resolved; the test's own budget
 * stays the ceiling. The host of the terminals, which the service starts, holds the same pipes.
 */
async function closeEndingService(closing: Promise<unknown>, home: string, stopped: Set<number>, watch: CloseWatch): Promise<void> {
  let closed = false;
  const done = closing.then(() => {
    closed = true;
  });
  const since = Date.now();
  let told = false;
  while (!closed) {
    await stopEngineOf(home, stopped);
    await stopTerminalsOf(home);
    await watch.tick().catch(() => undefined);
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 250))]);
    if (!closed && !told && Date.now() - since > SLOW_CLOSE_MS) {
      told = true;
      await watch.slow().catch(() => undefined);
    }
  }
}

/** What the close loop does each turn (`tick`: answer a prompt that stands now) and once when it is slow. */
interface CloseWatch {
  readonly tick: () => Promise<void>;
  readonly slow: () => Promise<void>;
}

/** The line main writes for a native message box raised while the fixture closes the app. */
const QUIT_PROMPT_MARK = '[e2e quit prompt]';

/**
 * The quit guards' native questions (terminal: a busy shell; tickets: live runs with the service off) are
 * message boxes no Playwright locator reaches: one raised at teardown waited for a click until the test's
 * budget ran out. From the close on, main answers each with its first button (Quit / Stop the runs) and
 * writes it to stdout, so the teardown names the question instead of hanging on it.
 */
async function answerQuitPrompts(app: ElectronApplication): Promise<() => string[]> {
  const seen: string[] = [];
  let child: ReturnType<ElectronApplication['process']> | undefined;
  try {
    child = app.process();
  } catch {
    child = undefined; // a test that killed the app itself (D-334) leaves Playwright no process to hand out
  }
  if (child === undefined || child.exitCode !== null || child.killed) {
    return () => seen; // a dead app asks nothing at quit
  }
  child.stdout?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.startsWith(QUIT_PROMPT_MARK)) {
        seen.push(line.slice(QUIT_PROMPT_MARK.length).trim());
      }
    }
  });
  await app
    .evaluate(({ dialog }, mark) => {
      dialog.showMessageBox = ((...args: unknown[]) => {
        const options = (args.length > 1 ? args[1] : args[0]) as { message?: string } | undefined;
        process.stdout.write(`${mark} ${options?.message ?? ''}\n`);
        return Promise.resolve({ response: 0, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    }, QUIT_PROMPT_MARK)
    .catch(() => undefined);
  return () => seen;
}

/** A close that has not ended after this long prints the app log's tail (once). */
const SLOW_CLOSE_MS = 20_000;

/** The last lines of the app's own log (`<userData>/logs/drey.log`). */
function logTailOf(userDataDir: string): string {
  try {
    return fs.readFileSync(path.join(userDataDir, 'logs', 'drey.log'), 'utf8').split('\n').slice(-40).join('\n');
  } catch (error) {
    return `(no app log: ${String(error)})`;
  }
}

/** What closing one launch needs to know. */
export interface LaunchToClose {
  readonly app: ElectronApplication;
  readonly home: string;
  readonly userDataDir: string;
  /** The services already ended, so that a reused process id is never ended twice. */
  readonly stopped: Set<number>;
}

/**
 * Closes the app whatever it asks. The save-before-exit prompt (bug-5): a test that leaves a dirty document makes
 * main's intercepted close show the exit dialog, which would hang `app.close()` forever with nobody to answer it.
 * The close loop clicks "Exit without saving" whenever the dialog stands -- the session backups (ADR-0043) already
 * keep those buffers restorable, which is exactly what that button promises. (One click attempt within 5 s missed a
 * dialog the renderer raised later under load.) The quit guards' native questions are answered in main
 * (`answerQuitPrompts`).
 */
export async function closeApp({ app, home, userDataDir, stopped }: LaunchToClose): Promise<void> {
  const title = test.info().titlePath.join(' > ');
  // A live service holds `app.close()` up for about a minute. That goes for a spec's own home too: a failed test
  // never reaches the spec's own stop.
  await stopEngineOf(home, stopped);
  const quitPrompts = await answerQuitPrompts(app);
  const closing = app.close().catch(() => undefined);
  // The MAIN window's page (milestone 62: the splash window also exists at teardown time in principle, and
  // first/windows()[0] must not grab it).
  const win = app.windows().find((w) => w.url().startsWith('app://'));
  const exitWithoutSaving = win?.locator('app-exit-confirm-dialog .dialog button', { hasText: 'Exit without saving' });
  await closeEndingService(closing, home, stopped, {
    tick: async () => {
      if (exitWithoutSaving !== undefined && (await exitWithoutSaving.count()) > 0) {
        await exitWithoutSaving.click({ timeout: 2_000 });
      }
    },
    slow: async () => {
      console.warn(`app.close() still waits after ${SLOW_CLOSE_MS / 1000} s (${title}); the app log's tail:\n${logTailOf(userDataDir)}`);
    },
  });
  for (const prompt of quitPrompts()) {
    console.warn(`the app asked at quit (answered with its first button): ${prompt} (${title})`);
  }
}
