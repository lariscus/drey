/**
 * Stdio <-> HTTP bridge for MCP clients that spawn a subprocess (Claude
 * Desktop and the like). It is NOT part of the Electron main process: the
 * client launches it with `node`, it reads newline-delimited JSON-RPC on
 * stdin, forwards each message to Drey's localhost endpoint
 * (`http://127.0.0.1:$DREY_MCP_PORT/mcp`) and writes the response back on
 * stdout.
 *
 * Config the client uses -- Drey shows the exact block, with the real
 * absolute path, in Settings -> MCP. Packaged, that path is under
 * `resources/app.asar.unpacked/` (the script is `asarUnpack`'d so an
 * external `node` can execute it -- see `stdioBridgePath()` in app-paths.ts):
 *   {
 *     "command": "node",
 *     "args": ["<abs>/dist-electron/electron/mcp/stdio-bridge.js"],
 *     "env": { "DREY_MCP_PORT": "4319" }
 *   }
 *
 * While Drey asks for a key, the block also carries `DREY_MCP_KEY`. It comes in the environment, never as an argument:
 * a command line is open to other programs of the computer.
 *
 * With each message go the folder the client started it in and the Git branch checked out there, so that a question of
 * the program can say where it comes from. Drey shows them and allows nothing by them.
 *
 * This file imports nothing of Drey: it is unpacked from the app alone.
 *
 * Requires the Drey window to be running with the HTTP endpoint enabled.
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import * as readline from 'node:readline';

interface Message {
  readonly id?: unknown;
  readonly method?: unknown;
}

const isRequest = (message: Message | null): boolean => typeof message?.method === 'string' && message.id !== undefined;

/**
 * The ids an answer to this line carries: one per request, `[null]` for a line that is not JSON. Empty for a
 * notification or a client's own reply: JSON-RPC allows no answer to those, not even an error.
 */
function answerIds(line: string): unknown[] {
  let parsed: Message | Message[] | null;
  try {
    parsed = JSON.parse(line) as Message | Message[] | null;
  } catch {
    return [null];
  }
  return (Array.isArray(parsed) ? parsed : [parsed]).filter(isRequest).map((message) => message?.id);
}

const port = Number(process.env['DREY_MCP_PORT'] ?? '4319');
const key = (process.env['DREY_MCP_KEY'] ?? '').trim();

/** Kept from the start: the folder may be gone by the next message. */
const folder = process.cwd();

/** The branch checked out where `dir` lies, read anew each time; null outside a repository and on no branch. */
function branchAt(dir: string): string | null {
  for (let at = dir; ; at = path.dirname(at)) {
    const head = headOf(path.join(at, '.git'));
    if (head !== null) {
      return /^ref: refs\/heads\/(.+)$/m.exec(head)?.[1]?.trim() ?? null;
    }
    if (path.dirname(at) === at) {
      return null;
    }
  }
}

/** The text of a repository's HEAD; `.git` is a file with the way to it in a worktree. Null where there is none. */
function headOf(git: string): string | null {
  try {
    const dir = fs.statSync(git).isDirectory() ? git : path.resolve(path.dirname(git), /^gitdir: (.+)$/m.exec(fs.readFileSync(git, 'utf-8'))?.[1]?.trim() ?? '');
    return fs.readFileSync(path.join(dir, 'HEAD'), 'utf-8');
  } catch {
    return null;
  }
}

/** A header holds plain ASCII, so the text is percent-encoded; none for text that cannot be. */
function header(name: string, text: string | null): Record<string, string> {
  try {
    return text === null ? {} : { [name]: encodeURIComponent(text) };
  } catch {
    return {}; // half a character, as a Windows file name may hold
  }
}

/** Surfaces a JSON-RPC error rather than killing the client's session; empty for a line that takes no answer. */
function errorAnswer(line: string, text: string): string {
  const errors = answerIds(line).map((id) => ({ jsonrpc: '2.0', id, error: { code: -32000, message: text } }));
  return errors.length === 0 ? '' : JSON.stringify(line.startsWith('[') ? errors : errors[0]);
}

function forward(message: string): Promise<string> {
  return new Promise((resolve) => {
    const body = Buffer.from(message, 'utf-8');
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // The endpoint's Streamable HTTP transport requires both.
          Accept: 'application/json, text/event-stream',
          'Content-Length': body.length,
          ...header('X-Drey-Folder', folder),
          ...header('X-Drey-Branch', branchAt(folder)),
          ...(key === '' ? {} : { Authorization: `Bearer ${key}` }),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve(
            res.statusCode === 401
              ? errorAnswer(message, 'Drey refused the key. Copy the client configuration from Settings, MCP server again.')
              : Buffer.concat(chunks).toString('utf-8'),
          ),
        );
      },
    );
    req.on('error', (err) => {
      resolve(
        errorAnswer(message, `Drey MCP endpoint unreachable on 127.0.0.1:${port} (${err.message}). Is Drey running with the HTTP endpoint enabled?`),
      );
    });
    req.end(body);
  });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (trimmed === '') {
    return;
  }
  void forward(trimmed).then((response) => {
    if (response.trim() !== '' && answerIds(trimmed).length > 0) {
      process.stdout.write(response.replace(/\n/g, ' ') + '\n');
    }
  });
});
