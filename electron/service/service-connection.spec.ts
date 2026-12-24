import { describe, expect, it, vi } from 'vitest';
import { ServiceConnection } from './service-connection';

function rig() {
  const settle: { resolve: (came: 'ready' | 'nothing') => void; reject: (error: Error) => void }[] = [];
  const changed = vi.fn();
  const connection = new ServiceConnection();
  connection.onChanged(changed);
  const start = (): Promise<'ready' | 'nothing'> => connection.track(new Promise((resolve, reject) => settle.push({ resolve, reject })));
  return { connection, settle, changed, start };
}

describe('ServiceConnection', () => {
  it('connects while a start is under way, and stands as the start ended', async () => {
    const { connection, settle, changed, start } = rig();
    const started = start();
    expect(connection.standing.state).toBe('connecting');
    const heard = vi.fn();
    const settled = connection.settled().then(heard);
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
    settle[0]!.resolve('ready');
    await started;
    await settled;
    expect(connection.standing).toEqual({ state: 'ready', reason: null, gaveUp: false });
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('a failed start keeps its reason', async () => {
    const { connection, settle, start } = rig();
    const started = start();
    settle[0]!.reject(new Error('spawn refused'));
    await expect(started).rejects.toThrow('spawn refused');
    expect(connection.standing).toEqual({ state: 'failed', reason: 'spawn refused', gaveUp: false });
  });

  it('nothing to start the service for is no failure', async () => {
    const { connection, settle, start } = rig();
    const started = start();
    settle[0]!.resolve('nothing');
    expect(await started).toBe('nothing');
    expect(connection.standing).toEqual({ state: 'unset', reason: null, gaveUp: false });
  });

  it('two starts at once: it connects until both have ended', async () => {
    const { connection, settle, start } = rig();
    const first = start();
    const second = start();
    settle[0]!.reject(new Error('gone'));
    await expect(first).rejects.toThrow('gone');
    expect(connection.standing.state).toBe('connecting');
    settle[1]!.resolve('ready');
    await second;
    await connection.settled();
    expect(connection.standing.state).toBe('ready');
  });

  it("a service that is another Drey's is not ready, and says why", () => {
    const { connection } = rig();
    connection.adopted();
    connection.foreign('another Drey runs it');
    expect(connection.standing).toEqual({ state: 'failed', reason: 'another Drey runs it', gaveUp: false });
    connection.adopted();
    expect(connection.standing.state).toBe('ready');
  });

  it("once another Drey's service has left, it is a stopped one and no longer that Drey's; a failed start keeps its reason", () => {
    const { connection } = rig();
    connection.adopted();
    connection.foreign('another Drey runs it');
    connection.left();
    expect(connection.standing).toEqual({ state: 'ready', reason: null, gaveUp: false });
    connection.gaveUp('spawn refused');
    connection.left();
    expect(connection.standing).toEqual({ state: 'failed', reason: 'spawn refused', gaveUp: true });
  });
});
