/**
 * One Drey at a time changes the folder of the voice: a second one, such as a version that is being built, would take
 * the files away under the first. The claim is a named pipe, which Windows takes back when its process ends, however it
 * ends. Elsewhere Drey installs nothing, and there is no claim.
 */
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:net';

const claim = (name: string): Promise<Server | null> =>
  new Promise((resolve, reject) => {
    const server = createServer((socket) => void socket.destroy());
    server.once('error', (error: NodeJS.ErrnoException) => (error.code === 'EADDRINUSE' || error.code === 'EACCES' ? resolve(null) : reject(error)));
    server.listen(name, () => resolve(server));
    server.unref();
  });

export class OneDrey {
  private readonly name: string;
  private uses = 0;
  /** null inside: another Drey has the folder. */
  private held: Promise<Server | null> | null = null;
  private released: Promise<void> = Promise.resolve();

  constructor(root: string) {
    this.name = `\\\\.\\pipe\\drey-voice-${createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 32)}`;
  }

  /** Does `act` while no other Drey changes the folder. Several at once in this Drey share the claim. */
  async during<T>(act: () => Promise<T>): Promise<T | 'busy'> {
    if (process.platform !== 'win32') {
      return act();
    }
    this.uses += 1;
    this.held ??= this.released.then(() => claim(this.name));
    try {
      return (await this.held) === null ? 'busy' : await act();
    } finally {
      this.uses -= 1;
      if (this.uses === 0) {
        await this.release();
      }
    }
  }

  private async release(): Promise<void> {
    const { held } = this;
    this.held = null;
    this.released = Promise.resolve(held).then(
      (server) => new Promise<void>((resolve) => (server ? void server.close(() => resolve()) : resolve())),
      () => undefined,
    );
    await this.released;
  }
}
