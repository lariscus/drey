import { utilityProcess } from 'electron';
import path from 'node:path';
import type { RecognizerCommand, RecognizerNotice } from './recognizer-words';

export interface RecognizerProcess {
  post(command: RecognizerCommand): void;
  onNotice(listener: (notice: RecognizerNotice) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}

/** What the recognizer sees of the environment: what Windows needs to start it. */
const KEPT = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'PATH'];

/** Its output is not read: a program of someone else could write there what it heard. */
export function startRecognizer(): RecognizerProcess {
  const env = Object.fromEntries(KEPT.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
  const child = utilityProcess.fork(path.join(__dirname, 'recognizer-entry.js'), [], { serviceName: 'Drey speech recognition', stdio: 'ignore', env, execArgv: ['--expose-gc'] });
  return {
    post: (command) => child.postMessage(command),
    onNotice: (listener) => void child.on('message', listener),
    onExit: (listener) => void child.on('exit', () => listener()),
    kill: () => void child.kill(),
  };
}
