import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DreyPresence } from './drey-presence';

/** The connection that says a Drey is here, against a server of this process. */

let server: Server;
let answer: (reply: ServerResponse) => void;
let open: ServerResponse[];

beforeEach(async () => {
  open = [];
  answer = (reply) => {
    reply.writeHead(200).flushHeaders();
    open.push(reply);
  };
  server = createServer((_request, reply) => answer(reply));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const endpoint = (): { port: number; token: string } => ({ port: (server.address() as AddressInfo).port, token: 't' });

describe('DreyPresence', () => {
  it('a connection that breaks is reported and opened again', async () => {
    const lost = vi.fn();
    const presence = new DreyPresence({ lost, retryMs: 1 });
    presence.be(endpoint());
    await vi.waitFor(() => expect(open).toHaveLength(1));
    await vi.waitFor(() => expect(presence.held).toBe(true));
    expect(lost).not.toHaveBeenCalled();
    open[0]?.end();
    await vi.waitFor(() => expect(open).toHaveLength(2));
    expect(lost).toHaveBeenCalledTimes(1);
    presence.leave();
    expect(presence.held).toBe(false);
    await presence.idle();
  });

  it('every try that fails is reported, until the Drey leaves', async () => {
    answer = (reply) => void reply.writeHead(503).end();
    const lost = vi.fn();
    const presence = new DreyPresence({ lost, retryMs: 1 });
    presence.be(endpoint());
    await vi.waitFor(() => expect(lost.mock.calls.length).toBeGreaterThan(2));
    presence.leave();
    await presence.idle();
  });

  it('a service older than the route is left alone: nothing is held open and nothing is lost', async () => {
    answer = (reply) => void reply.writeHead(404).end();
    const lost = vi.fn();
    const presence = new DreyPresence({ lost, retryMs: 1 });
    presence.be(endpoint());
    await presence.idle();
    expect(lost).not.toHaveBeenCalled();
  });

  it('the same service again keeps the connection', async () => {
    const presence = new DreyPresence({ retryMs: 1 });
    presence.be(endpoint());
    await vi.waitFor(() => expect(open).toHaveLength(1));
    presence.be(endpoint());
    expect(open).toHaveLength(1);
    presence.leave();
    await presence.idle();
  });
});
