import { describe, expect, it, vi } from 'vitest';
import { RunningPrograms, type RunningProgramsDeps } from './running-programs';

const PIDS: Readonly<Record<string, number>> = { idle: 10, editor: 20, server: 30 };
const process = (pid: number, parentPid: number, name: string, createdAt: number) => ({ pid, parentPid, name, createdAt });
const SHELLS = [process(10, 1, 'pwsh.exe', 100), process(20, 1, 'pwsh.exe', 100)];
const EDITOR = process(21, 20, 'notepad.exe', 200);

function programs(over: Partial<RunningProgramsDeps> = {}) {
  const family = vi.fn(async () => [...SHELLS, EDITOR, process(11, 10, 'conhost.exe', 100)]);
  const running = new RunningPrograms({
    host: { busy: async (id) => id === 'server' },
    registry: { pidOf: (id) => PIDS[id] ?? null },
    runs: { isLive: (id) => id === 'run' },
    family,
    ...over,
  });
  return { running, family };
}

describe('RunningPrograms', () => {
  it('counts a terminal with a program on its console, one with a window opened from it, and a command run', async () => {
    const { running, family } = programs();
    expect(await running.count(['idle', 'editor', 'server', 'run'])).toBe(3);
    expect(family).toHaveBeenCalledTimes(1);
    expect(family).toHaveBeenCalledWith([10, 20]);
  });

  it('looks at the processes only when a shell seems idle', async () => {
    const { running, family } = programs();
    expect(await running.count(['server', 'run'])).toBe(2);
    expect(await running.count([])).toBe(0);
    expect(family).not.toHaveBeenCalled();
  });

  it('counts a shell nobody could look into, so that the owner is asked', async () => {
    expect(await programs({ family: async () => null }).running.count(['idle'])).toBe(1);
  });

  it('knows a process that is older than the shell with the pid of its parent', async () => {
    const stranger = process(12, 10, 'notepad.exe', 50);
    expect(await programs({ family: async () => [...SHELLS, stranger] }).running.count(['idle'])).toBe(0);
  });

  it('goes by the console alone where the end of a terminal reaches no window', async () => {
    const { running } = programs({ family: undefined });
    expect(await running.count(['idle', 'editor', 'server'])).toBe(1);
  });

  it('takes a console that cannot be asked as idle', async () => {
    const { running } = programs({ host: { busy: () => Promise.reject(new Error('gone')) } });
    expect(await running.count(['idle', 'server'])).toBe(0);
  });
});
