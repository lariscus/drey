/**
 * The publisher's repository on this computer, for specs of *From Lariscus*: a bare repository that Git's own HTTP
 * program serves on a free port of 127.0.0.1. The list is written by the script the publisher uses.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { writePluginZip } from './plugin-zip';

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'plugin-list.mjs');

export class PluginListServer {
  /** How fast a large answer goes out; null: at once. */
  bytesPerSecond: number | null = null;
  /** Asks for a sign-in, as GitHub does for a repository this person may not see. */
  closed = false;
  asked = 0;
  private readonly work: string;
  private readonly server = createServer((request, response) => void this.serve(request, response).catch(() => response.destroy()));

  constructor(private readonly root: string) {
    this.work = path.join(root, 'work');
  }

  get address(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/served/plugins.git`;
  }

  async start(): Promise<this> {
    const served = path.join(this.root, 'served', 'plugins.git');
    mkdirSync(served, { recursive: true });
    mkdirSync(this.work, { recursive: true });
    this.git(['init', '-q', '--bare', '-b', 'main', served]);
    // What GitHub allows: to leave the files out, and to ask for one of them.
    this.git([`--git-dir=${served}`, 'config', 'uploadpack.allowFilter', 'true']);
    this.git([`--git-dir=${served}`, 'config', 'uploadpack.allowAnySHA1InWant', 'true']);
    this.git(['init', '-q', '-b', 'main']);
    this.git(['remote', 'add', 'origin', served]);
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return this;
  }

  /** Puts a package with this manifest on the list and publishes it. */
  publish(manifest: Readonly<Record<string, unknown>>, line: string, files: Readonly<Record<string, string | Buffer>>): void {
    const zip = writePluginZip(path.join(this.root, 'package.zip'), { 'plugin.json': JSON.stringify(manifest), ...files });
    execFileSync(process.execPath, [SCRIPT, this.work, zip, line], { stdio: ['ignore', 'ignore', 'inherit'] });
    this.git(['add', '-A']);
    this.git(['-c', 'user.name=Test', '-c', 'user.email=test@drey.invalid', 'commit', '-q', '-m', 'List']);
    this.git(['push', '-q', 'origin', 'main']);
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private git(args: readonly string[]): void {
    execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: this.work, stdio: ['ignore', 'ignore', 'inherit'] });
  }

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    this.asked++;
    if (this.closed) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Test"' }).end();
      return;
    }
    const { pathname, search } = new URL(request.url!, 'http://127.0.0.1');
    const head = request.headers;
    const child = spawn('git', ['http-backend'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: this.root,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: pathname,
        QUERY_STRING: search.slice(1),
        REQUEST_METHOD: request.method,
        CONTENT_TYPE: head['content-type'] ?? '',
        HTTP_CONTENT_ENCODING: String(head['content-encoding'] ?? ''),
        GIT_PROTOCOL: String(head['git-protocol'] ?? ''),
        ...(head['content-length'] === undefined ? {} : { CONTENT_LENGTH: head['content-length'] }),
      },
    });
    child.stdin.on('error', () => undefined);
    request.pipe(child.stdin);
    const answer: Buffer[] = [];
    for await (const chunk of child.stdout) {
      answer.push(chunk as Buffer);
    }
    const whole = Buffer.concat(answer);
    const end = whole.indexOf('\r\n\r\n');
    for (const line of whole.subarray(0, end).toString().split('\r\n')) {
      const [name, value] = [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()];
      if (name === 'Status') {
        response.statusCode = Number.parseInt(value, 10);
      } else {
        response.setHeader(name, value);
      }
    }
    await this.send(response, whole.subarray(end + 4));
  }

  private async send(response: ServerResponse, body: Buffer): Promise<void> {
    const STEPS_PER_SECOND = 10;
    let rest = body;
    while (this.bytesPerSecond !== null && rest.length > 0 && !response.destroyed) {
      const part = Math.ceil(this.bytesPerSecond / STEPS_PER_SECOND);
      response.write(rest.subarray(0, part));
      rest = rest.subarray(part);
      await new Promise((resolve) => setTimeout(resolve, 1000 / STEPS_PER_SECOND));
    }
    response.end(rest);
  }
}
