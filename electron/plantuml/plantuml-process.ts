import { spawn } from 'node:child_process';
import type { PlantUmlExit, PlantUmlProcess, PlantUmlSpawner } from './plantuml-renderer';

/**
 * The real spawner: `java …` with the source on stdin, stdout and stderr
 * collected as UTF-8. No window on Windows. The security profile also goes
 * in as an environment variable for PlantUML versions that read only that.
 */
export const spawnPlantUml: PlantUmlSpawner = (java, args, stdin): PlantUmlProcess => {
  const child = spawn(java, [...args], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PLANTUML_SECURITY_PROFILE: 'SANDBOX' },
  });
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  child.stdout?.on('data', (chunk: Buffer) => out.push(chunk));
  child.stderr?.on('data', (chunk: Buffer) => err.push(chunk));
  const done = new Promise<PlantUmlExit>((resolve) => {
    let startError: string | undefined;
    child.on('error', (error) => {
      startError = error.message;
    });
    child.on('close', (code) => {
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        ...(startError === undefined ? {} : { error: startError }),
      });
    });
  });
  // A process that died at once closes stdin under us: the write error is
  // answered by `close` above, never thrown.
  child.stdin?.on('error', () => undefined);
  child.stdin?.end(stdin, 'utf8');
  return {
    done,
    kill: () => {
      child.kill();
    },
  };
};
