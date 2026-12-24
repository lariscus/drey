import { describe, expect, it } from 'vitest';
import { ServiceStay } from './service-stay';

const NOBODY = { dreyClients: 0, heldBy: null };

describe('a service that ends with Drey', () => {
  it('leaves after the grace also when the only Drey came and went between two looks', () => {
    let now = 0;
    const stay = new ServiceStay({ idleMs: 1_000, now: () => now, withDreyGraceMs: 10, firstDreyWaitMs: 120 });
    expect(stay.leaveReason('with-drey', NOBODY)).toBeNull();
    stay.saw(1);
    expect(stay.leaveReason('with-drey', NOBODY)).toBeNull();
    now = 10;
    expect(stay.leaveReason('with-drey', NOBODY)).toContain('Drey has gone');
  });

  it('waits longer for a first Drey that never came', () => {
    let now = 0;
    const stay = new ServiceStay({ idleMs: 1_000, now: () => now, withDreyGraceMs: 10, firstDreyWaitMs: 120 });
    now = 119;
    expect(stay.leaveReason('with-drey', NOBODY)).toBeNull();
    now = 120;
    expect(stay.leaveReason('with-drey', NOBODY)).toContain('Drey has gone');
  });
});
