import { beforeEach, describe, expect, it } from 'vitest';
import { INSTALLER_GONE_MS, NO_INSTALLER_MS, UPDATE_WAIT_MS, UpdateWait } from './update-wait';

let now: number;
let dreys: number;
let installerRuns: boolean;
let wait: UpdateWait;

beforeEach(() => {
  [now, dreys, installerRuns] = [1_000, 1, true];
  wait = new UpdateWait({ changed: () => undefined, dreys: () => dreys, alive: () => installerRuns, now: () => now });
});

describe('the wait of the service for an update', () => {
  it('goes on while the installer runs, also when a second Drey connects, but not for ever', () => {
    wait.announce(7);
    now += UPDATE_WAIT_MS - 1;
    wait.came();
    expect(wait.waiting).toBe(true);
    now += 1;
    expect(wait.waiting).toBe(false);
  });

  it('ends at once when the installer is gone and a Drey is there: it was cancelled, or a second one stayed', () => {
    wait.announce(7);
    expect(wait.waiting).toBe(true);
    installerRuns = false;
    expect(wait.waiting).toBe(false);
  });

  it('gives the new Drey a little time after the installer, and ends when it comes', () => {
    for (const comes of [true, false]) {
      [dreys, installerRuns] = [0, true];
      wait.announce(7);
      installerRuns = false;
      expect(wait.waiting).toBe(true);
      if (comes) {
        wait.came();
      } else {
        now += INSTALLER_GONE_MS;
      }
      expect(wait.waiting).toBe(false);
    }
  });

  it('without an installer it ends when a Drey connects, whoever else is connected, and soon in any case', () => {
    dreys = 2;
    wait.announce(null);
    expect(wait.waiting).toBe(true);
    wait.came();
    expect(wait.waiting).toBe(false);
    wait.announce(null);
    now += NO_INSTALLER_MS;
    expect(wait.waiting).toBe(false);
  });
});
