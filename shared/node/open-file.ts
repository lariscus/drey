/**
 * Opens a file in the program the system has for it; answers with a failure in words, empty when it went out. The caller
 * has checked that the file is there and may be opened.
 *
 * On Windows the desktop opens it: a program that Electron's `shell.openPath` starts gets Drey's own environment, and
 * an editor would hand that on to its terminals (`program-search.ts`).
 */
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import { userEnvironment } from './program-search';

export function openFile(file: string, openPath: (file: string) => Promise<string>): Promise<string> {
  if (process.platform !== 'win32') {
    return openPath(file);
  }
  const explorer = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'explorer.exe');
  return new Promise((resolve) => {
    // Quoted by hand: explorer reads a comma outside quotes as the end of the path, and no Windows path holds a quote.
    const child = spawn(explorer, [`"${path.resolve(file)}"`], { env: userEnvironment(), windowsVerbatimArguments: true, detached: true, stdio: 'ignore' });
    child.once('error', (error) => resolve(error.message));
    child.once('spawn', () => {
      child.unref();
      resolve('');
    });
  });
}
