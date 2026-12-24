import { describe, expect, it } from 'vitest';
import { i18n } from '../../shared/i18n';
import type { ComponentFacts } from '../../shared/service-window/contract';
import { STATUS_COLOURS, trayTooltip, trayVerdictOf, type TrayStatusFacts } from './tray-status';

/** req-276: the service's state → the dot's colour and the tooltip's words. */
const t = (key: string, params?: Record<string, string | number>): string => i18n.lookup(key, params);

const row = (label: string, state: ComponentFacts['state']) => ({ label, state });
const healthy = [row('Index', 'running'), row('Sync', 'sleeping'), row('Clock', 'stopped')];
const facts = (over: Partial<TrayStatusFacts>): TrayStatusFacts => ({ locked: true, status: {}, components: healthy, waiting: 0, ...over });

describe('trayVerdictOf', () => {
  it('no lock and no answer: stopped (grey)', () => {
    expect(trayVerdictOf(facts({ locked: false, status: null }))).toEqual({ status: 'stopped', problem: null });
  });

  it('a lock whose service does not answer: a problem (red)', () => {
    expect(trayVerdictOf(facts({ status: null }))).toEqual({ status: 'problem', problem: { kind: 'not_answering' } });
  });

  it('any failed component: a problem naming the first as they are drawn', () => {
    const components = [healthy[0]!, row('Sync', 'failed'), row('Clock', 'failed')];
    expect(trayVerdictOf(facts({ components }))).toEqual({ status: 'problem', problem: { kind: 'failed', component: 'Sync' } });
  });

  it('a part that did not start: a problem naming the part, after the components', () => {
    const status = { components: { notes: { state: 'failed' } }, notStarted: ['notes'] };
    expect(trayVerdictOf(facts({ status }))).toEqual({ status: 'problem', problem: { kind: 'part', part: 'notes' } });
    expect(trayVerdictOf(facts({ status, components: [row('Sync', 'failed')] })).problem?.kind).toBe('failed');
  });

  it('running (green) also with a component asleep, starting or off, and without any', () => {
    expect(trayVerdictOf(facts({})).status).toBe('running');
    expect(trayVerdictOf(facts({ components: [row('Sync', 'starting')] })).status).toBe('running');
    expect(trayVerdictOf(facts({ components: [] })).status).toBe('running');
  });

  it('something waits for the owner: needs you (amber), after every problem and only while the service answers', () => {
    expect(trayVerdictOf(facts({ waiting: 2 }))).toEqual({ status: 'needs-you', problem: null });
    expect(trayVerdictOf(facts({ waiting: 2, components: [row('Sync', 'failed')] })).status).toBe('problem');
    expect(trayVerdictOf(facts({ waiting: 2, status: { components: { notes: { state: 'failed' } }, notStarted: ['notes'] } })).status).toBe('problem');
    expect(trayVerdictOf(facts({ waiting: 2, locked: false, status: null })).status).toBe('stopped');
  });

  it('has one distinct colour per state', () => {
    const colours = Object.values(STATUS_COLOURS).map((rgb) => rgb.join(','));
    expect(new Set(colours).size).toBe(4);
  });
});

describe('trayTooltip', () => {
  it('names the state in words, and what is wrong on a second line', () => {
    expect(trayTooltip({ status: 'running', problem: null }, t)).toBe('Drey Service · running');
    expect(trayTooltip({ status: 'needs-you', problem: null }, t)).toBe('Drey Service · needs you');
    expect(trayTooltip({ status: 'stopped', problem: null }, t)).toBe('Drey Service · stopped');
    expect(trayTooltip({ status: 'problem', problem: { kind: 'failed', component: 'Sync' } }, t)).toBe('Drey Service · problem\nSync failed');
    expect(trayTooltip({ status: 'problem', problem: { kind: 'part', part: 'notes' } }, t)).toBe('Drey Service · problem\nThe part “notes” did not start');
    expect(trayTooltip({ status: 'problem', problem: { kind: 'not_answering' } }, t)).toBe('Drey Service · problem\nThe service does not answer');
  });
});
