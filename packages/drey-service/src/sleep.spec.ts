import { describe, expect, it } from 'vitest';
import { DEFAULT_SERVICE_IDLE_MS, ServiceIdleWatch, serviceIdleMsOf, serviceSleepVerdict, type ServiceLiveness } from './sleep';

/**
 * When Drey Service itself may leave (req-164). What a part has to keep it for is the part's to say
 * (Crew's: `crew-holds.spec.ts`).
 */
const idle: ServiceLiveness = { dreyClients: 0, heldBy: null };

describe('the service sleep verdict', () => {
  it('nothing holding it: it may sleep', () => {
    expect(serviceSleepVerdict(idle)).toEqual({ sleep: true });
  });

  it('a Drey on the event stream holds it', () => {
    expect(serviceSleepVerdict({ ...idle, dreyClients: 1 })).toEqual({ sleep: false, reason: 'drey' });
  });

  it('a part with work holds it, by the reason it gives', () => {
    expect(serviceSleepVerdict({ ...idle, heldBy: 'runner' })).toEqual({ sleep: false, reason: 'runner' });
  });

  it('names the first holder when several hold', () => {
    expect(serviceSleepVerdict({ dreyClients: 2, heldBy: 'runner' })).toEqual({ sleep: false, reason: 'drey' });
  });
});

describe('the service idle span', () => {
  it('counts from the moment the last holder let go, not from the last request', () => {
    let now = 0;
    const watch = new ServiceIdleWatch(1_000, () => now);
    now = 500;
    expect(watch.expired({ ...idle, dreyClients: 1 })).toBe(false);
    now = 5_000;
    // Drey closed at 5 s: the span starts now.
    expect(watch.expired(idle)).toBe(false);
    now = 5_900;
    expect(watch.expired(idle)).toBe(false);
    now = 6_000;
    expect(watch.expired(idle)).toBe(true);
  });

  it('a holder coming back resets the clock', () => {
    let now = 0;
    const watch = new ServiceIdleWatch(1_000, () => now);
    now = 900;
    expect(watch.expired(idle)).toBe(false);
    expect(watch.expired({ ...idle, heldBy: 'runner' })).toBe(false);
    now = 1_500;
    expect(watch.expired(idle)).toBe(false);
    now = 2_500;
    expect(watch.expired(idle)).toBe(true);
  });

  it('a paired device keeps it awake however long nothing else happens', () => {
    let now = 0;
    const watch = new ServiceIdleWatch(1_000, () => now);
    now = 10 * 60 * 60_000;
    expect(watch.expired({ ...idle, heldBy: 'remote gateway' })).toBe(false);
  });

  it('a fresh service with nobody coming counts from its start', () => {
    let now = 0;
    const watch = new ServiceIdleWatch(1_000, () => now);
    now = 1_000;
    expect(watch.expired(idle)).toBe(true);
  });

  it('the span setting: minutes, 15 by default', () => {
    expect(serviceIdleMsOf(30)).toBe(30 * 60_000);
    expect(serviceIdleMsOf(undefined)).toBe(DEFAULT_SERVICE_IDLE_MS);
    expect(serviceIdleMsOf(0)).toBe(DEFAULT_SERVICE_IDLE_MS);
    expect(serviceIdleMsOf('10')).toBe(DEFAULT_SERVICE_IDLE_MS);
  });
});
