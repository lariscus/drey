/**
 * Shared spawn machinery for the CLI backends (ADR-0047): the process
 * analogue of the HTTP providers' `send()`. The base owns everything that
 * leaves the app once per call -- spawn, prompt on stdin, line-wise stdout
 * parsing, abort -> process-tree kill, and the error mapping -- so a
 * concrete CLI provider only describes its arguments and its event
 * dialect (`buildArgs` / `handleLine`).
 *
 * Design notes:
 * - **No timeout** (ADR-0014), like every provider. Cancellation is the
   caller's `AbortSignal`; aborting kills the whole process tree (Windows:
   `taskkill /pid <pid> /T /F` -- a plain kill would orphan CLI child
   processes; elsewhere a signal to the CLI's process group) and rejects
   with `name: 'AbortError'`, the same shape the
   fetch `AbortError` has, so `isAbortError` keeps working unchanged.
 * - On Windows the spawn uses `shell: true`, because npm-installed CLI
   shims are `.cmd` files Node cannot exec directly. Everything
   user-controlled that reaches argv (model id, session ref) MUST pass
   `isValidCliToken` (a shell metacharacter there would execute); the
   prompt itself never touches argv -- it goes through stdin.
 * - The HTTP debug log is not fed: its entries are shaped like HTTP
   exchanges (url/status/headers), which a CLI invocation doesn't have.
 * - The child runs in the provider's own empty folder (`workdir`), never in the
 *   app's or a vault's: what the program finds beside it, it could read. The
 *   folder is the same for every call, since a CLI keys its sessions by it.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  LlmCapabilities,
  LlmChatResult,
  ChatMessage,
  flattenMessages,
} from '../../../shared/llm';
import { LlmConnectionTest } from '../../../shared/ipc-api';
import { LlmClient, LlmChatOptions } from '../llm-client';
import { LlmError } from '../llm-errors';
import { killTree } from '../../../shared/node/process-tree';
import { userEnvironment } from '../../../shared/node/program-search';
import { CLI_SPAWN, missingCli, runningClis } from './cli-process';
import { CliReply, type CliLineHandler } from './cli-reply';

/** `GET /models` keeps its 8 s deadline; `--version` probes are the same class of cheap call. */
const PROBE_TIMEOUT_MS = 8_000;

/** npm-installed CLIs are `.cmd` files there, which only the shell runs (see above). */
const WINDOWS_SHELL = process.platform === 'win32';

/**
 * Strict token for anything user-controlled that reaches CLI argv. Model
 * ids and session ids are plain tokens (`glm-4.6`,
 * `a1b2c3-…`); anything with whitespace or a shell metacharacter is
 * rejected rather than escaped -- with `shell: true` on Windows an
 * escaping bug would be command execution.
 */
export function isValidCliToken(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:\/+-]*$/.test(value);
}

export abstract class CliProviderBase implements LlmClient {
  abstract readonly id: LlmClient['id'];
  abstract capabilities(): LlmCapabilities;

  /** The executable name as it must appear on PATH (`claude`, `copilot`). */
  protected abstract readonly exe: string;
  /** Argv for a chat call; the `-p`-style print flag included. The prompt goes to stdin. */
  protected abstract buildArgs(options: LlmChatOptions): string[];
  /** What the program reads on its input: the transcript as one prompt, unless its dialect takes more than text. */
  protected input(messages: readonly ChatMessage[], _options: LlmChatOptions): string {
    return flattenMessages(messages);
  }
  /** The folder the program runs in, emptied for every call. */
  protected abstract workdir(): string;
  /** Files of Drey's own that the program is started with, by name, in that folder. */
  protected files(): Readonly<Record<string, string>> {
    return {};
  }
  /** One stdout line of this CLI's output dialect. */
  protected abstract handleLine: CliLineHandler;

  listModels(): Promise<string[]> {
    // CLIs have no model listing endpoint -- the Settings screen lets the
    // user type the id, exactly like a server without /models.
    return Promise.resolve([]);
  }

  /** Probes `exe --version`: the cheapest "is the CLI installed and runnable" check. */
  async testConnection(): Promise<LlmConnectionTest> {
    try {
      const version = await this.probe(['--version']);
      return {
        ok: true,
        message: `${this.exe} CLI detected${version ? ` (${version})` : ''}. Authentication and model access are the CLI's own.`,
        models: [],
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const missing = missingCli(this.exe, err as NodeJS.ErrnoException);
      return {
        ok: false,
        message: missing ?? `Could not run ${this.exe} -- ${detail}`,
        models: [],
      };
    }
  }

  /**
   * One CLI round-trip: flatten the transcript to a prompt, spawn, feed
   * stdin, parse stdout line by line, kill on abort, and resolve with what
   * the sink collected. There is no timeout -- the user cancels.
   */
  chat(messages: readonly ChatMessage[], options: LlmChatOptions = {}): Promise<LlmChatResult> {
    const prompt = this.input(messages, options);
    const args = this.buildArgs(options); // may throw LlmError('disabled' | ...) -- before spawn, by design.
    const cwd = emptiedFolder(this.workdir());
    for (const [name, text] of Object.entries(this.files())) {
      fs.writeFileSync(path.join(cwd, name), text);
    }
    return new Promise<LlmChatResult>((resolve, reject) => {
      let settled = false;
      const finish = (fn: () => void): void => {
        if (!settled) {
          settled = true;
          fn();
        }
      };

      const child = spawn(this.exe, shellArgs(args), {
        cwd,
        // Its own shells find programs as the user's do; the shell that finds the CLI looks in the emptied folder.
        env: userEnvironment(),
        stdio: ['pipe', 'pipe', 'pipe'],
        ...CLI_SPAWN,
      });

      runningClis.add(child, () => (settled = true));

      const reply = new CliReply(this.exe, this.handleLine, options.onDelta, options.onReasoning);
      let stderrTail = '';
      let aborted = false;

      const rejectAbort = (): void => {
        const err = new Error('Generation cancelled.');
        err.name = 'AbortError';
        finish(() => reject(err));
      };

      if (options.signal) {
        if (options.signal.aborted) {
          killTree(child);
          rejectAbort();
          return;
        }
        options.signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            killTree(child);
            rejectAbort();
          },
          { once: true },
        );
      }

      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        if (settled) {
          return;
        }
        try {
          reply.feed(chunk);
        } catch (err) {
          killTree(child);
          finish(() => reject(err));
        }
      });

      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        // Keep only the tail -- CLIs write progress noise, but the last
        // lines are what an error message needs.
        stderrTail = (stderrTail + chunk).slice(-2000);
      });

      child.on('error', (err: NodeJS.ErrnoException) => {
        finish(() => reject(new LlmError('spawn', missingCli(this.exe, err) ?? `${this.exe}: ${err.message}`)));
      });

      child.on('close', (code) => {
        if (aborted) {
          return; // The abort listener already rejected.
        }
        if (code !== 0) {
          const detail = stderrTail.trim().split('\n').slice(-3).join(' | ');
          finish(() =>
            reject(
              new LlmError(
                'spawn',
                missingCli(this.exe, {}) ?? `${this.exe} exited with code ${code}${detail ? `: ${detail}` : ''}`,
              ),
            ),
          );
          return;
        }
        try {
          const answer = reply.result();
          finish(() => resolve(answer));
        } catch (err) {
          finish(() => reject(err));
        }
      });

      // The prompt rides stdin -- never argv (see the shell note above).
      child.stdin?.on('error', () => {
        /* EPIPE when the CLI exits early: the close handler reports it. */
      });
      child.stdin?.end(prompt);
    });
  }

  /** `exe <args>` with the same spawn settings as chat, first stdout line(s) back. */
  private probe(args: string[]): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      // In Drey's own environment, with which the shell looks for the CLI on PATH only: Drey's folder may be a vault.
      const child = spawn(this.exe, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        ...CLI_SPAWN,
      });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        killTree(child);
        reject(new LlmError('spawn', `${this.exe} did not answer within ${PROBE_TIMEOUT_MS / 1000}s`));
      }, PROBE_TIMEOUT_MS);
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        out += chunk;
      });
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        err += chunk;
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(
            new LlmError('spawn', `${this.exe} exited with code ${code}: ${err.trim().slice(0, 200)}`),
          );
          return;
        }
        resolve(out.trim().split('\n')[0] ?? '');
      });
    });
  }
}

/** An empty argument is lost in the command line Windows' shell gets, and the option would take the next one: quoted there. */
function shellArgs(args: readonly string[]): string[] {
  return args.map((arg) => (WINDOWS_SHELL && arg === '' ? '""' : arg));
}

/** `folder`, made when it is missing, with nothing in it. */
function emptiedFolder(folder: string): string {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(folder)) {
    fs.rmSync(path.join(folder, name), { recursive: true, force: true });
  }
  return folder;
}
