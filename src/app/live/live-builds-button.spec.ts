import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { LiveBuildsStatus } from '../../../shared/ipc-api';
import { SettingsTabService } from '../settings/settings-tab.service';
import { LiveBuildsButton } from './live-builds-button';
import { LiveBuildsService } from './live-builds.service';
import { catalogKeys } from '../../../shared/i18n';
import { LIVE_ERROR_KEYS, LIVE_FAILURE_KEYS, liveFailureKey, liveViewOf, rejectedRowsOf } from './live-view';

const BASE: LiveBuildsStatus = {
  home: 'E:/projects/Drey-live',
  self: 'aaaaaaaaa',
  current: 'aaaaaaaaa',
  previous: null,
  trial: null,
  rejected: [],
  lastFailure: null,
  offer: null,
  offerDiverged: null,
  offerError: null,
  slots: ['aaaaaaaaa'],
  launcher: null,
  backKind: null,
  reopened: {},
};

const OFFER: LiveBuildsStatus = {
  ...BASE,
  offer: { head: 'bbbbbbbbb', milestones: [950, 951], titles: ['Milestone 951 - one', 'Milestone 950 - two'], kind: 'app', built: false },
};

const TRIAL: LiveBuildsStatus = { ...BASE, self: 'bbbbbbbbb', trial: { build: 'bbbbbbbbb', from: 'aaaaaaaaa', startedAt: '', state: 'running', kind: 'app-and-service' } };

describe('the live builds view (req-1012)', () => {
  it('shows nothing without a live home or anything to do', () => {
    expect(liveViewOf(null).mode).toBe('none');
    expect(liveViewOf(BASE).mode).toBe('none');
  });

  it('a trial is Accept/Reject in the build under trial, a step in the build that hands over', () => {
    expect(liveViewOf(TRIAL)).toMatchObject({ mode: 'trial', build: 'bbbbbbbbb', dot: true });
    const handing = { ...TRIAL, self: 'aaaaaaaaa', launcher: { pid: 7, command: 'try', at: '' }, trial: { ...TRIAL.trial!, state: 'building' as const } };
    expect(liveViewOf(handing)).toMatchObject({ mode: 'switching', step: 'building', dot: false, busy: true });
  });

  it('a trial no launcher works on and that does not run here is stuck: cleared or rejected, never an action-less step', () => {
    const stuck = { ...TRIAL, self: 'aaaaaaaaa', trial: { ...TRIAL.trial!, state: 'starting' as const } };
    expect(liveViewOf(stuck)).toMatchObject({ mode: 'stuck', build: 'bbbbbbbbb', dot: true, clearable: true, busy: false });
    expect(liveViewOf({ ...stuck, self: 'bbbbbbbbb' })).toMatchObject({ mode: 'stuck', clearable: false });
  });

  it("says what went wrong by a catalog key, never the launcher's own words", () => {
    const known = new Set<string>(catalogKeys());
    for (const key of [...Object.values(LIVE_FAILURE_KEYS), ...Object.values(LIVE_ERROR_KEYS), 'live.failure.other']) {
      expect(known.has(key), key).toBe(true);
    }
    expect(liveFailureKey('runs-started')).toBe('live.failure.runs_started');
    expect(liveFailureKey('something new')).toBe('live.failure.other');
  });

  it('a failed start comes before the offer; the previous build is offered beside', () => {
    const failed = { ...OFFER, previous: 'ccccccccc', backKind: 'app' as const, lastFailure: { build: 'bbbbbbbbb', code: 'not-ready', reason: 'not ready within 180 s', log: 'x.log', at: '' } };
    expect(liveViewOf(failed)).toMatchObject({ mode: 'failed', build: 'bbbbbbbbb', backTo: 'ccccccccc' });
    expect(liveViewOf({ ...BASE, previous: 'ccccccccc' })).toMatchObject({ mode: 'back', dot: false });
  });

  it('a rejected build without tickets is listed as such, with its titles', () => {
    const rows = rejectedRowsOf({ ...BASE, rejected: [{ build: 'b', reason: 'x', at: '', tickets: [], titles: ['Milestone 9 - y'] }, { build: 'c', reason: '', at: '', tickets: ['T-1'], titles: [] }], reopened: { c: { at: '', tickets: { 'T-1': 'reopened' } } } });
    expect(rows).toEqual([
      { build: 'c', reason: '', noTicket: false, titles: [], reopened: ['T-1'] },
      { build: 'b', reason: 'x', noTicket: true, titles: ['Milestone 9 - y'], reopened: [] },
    ]);
  });
});

describe('LiveBuildsButton', () => {
  let fixture: ComponentFixture<LiveBuildsButton>;
  let live: LiveBuildsService;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (): HTMLButtonElement | null => root().querySelector('[data-rail-foot="live-builds"]');
  const open = (): void => {
    button()?.click();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [LiveBuildsButton] }).compileComponents();
    live = TestBed.inject(LiveBuildsService);
    vi.spyOn(live, 'refresh').mockResolvedValue(undefined);
    fixture = TestBed.createComponent(LiveBuildsButton);
  });

  it('appears only when there is something to do', () => {
    live.status.set(BASE);
    fixture.detectChanges();
    expect(button()).toBeNull();
    live.status.set(OFFER);
    fixture.detectChanges();
    expect(button()?.title).toBe('New build to try');
    expect(button()?.querySelector('.dot')).not.toBeNull();
  });

  it('an offer opens a menu at the button: Try with what it changes and the milestone titles', () => {
    live.status.set(OFFER);
    fixture.detectChanges();
    const tryBuild = vi.spyOn(live, 'tryBuild').mockResolvedValue(undefined);
    open();
    const row = root().querySelector<HTMLButtonElement>('[data-live="try"]');
    expect(row?.textContent).toContain('Try build bbbbbbbbb');
    expect(row?.textContent).toContain('App only');
    expect(Array.from(root().querySelectorAll('.live-title')).map((p) => p.textContent?.trim())).toEqual(['Milestone 951 - one', 'Milestone 950 - two']);
    row?.click();
    expect(tryBuild).toHaveBeenCalledWith('bbbbbbbbb');
  });

  it('during a trial Accept comes first; Reject asks what went wrong before it goes back', () => {
    live.status.set(TRIAL);
    fixture.detectChanges();
    const reject = vi.spyOn(live, 'reject').mockResolvedValue(undefined);
    open();
    const rows = Array.from(root().querySelectorAll<HTMLElement>('[data-live]')).map((r) => r.dataset['live']);
    expect(rows).toEqual(['accept', 'reject', 'details']);
    root().querySelector<HTMLButtonElement>('[data-live="reject"]')?.click();
    fixture.detectChanges();
    expect(reject).not.toHaveBeenCalled();
    const area = root().querySelector<HTMLTextAreaElement>('#live-reject-reason');
    expect(root().querySelector('.live-reject-label')?.textContent).toBe('What went wrong?');
    area!.value = 'the editor loses text';
    area!.dispatchEvent(new Event('input'));
    root().querySelector<HTMLFormElement>('.live-reject')?.dispatchEvent(new Event('submit'));
    expect(reject).toHaveBeenCalledWith('the editor loses text');
  });

  it('a failure shows its catalog line, not the raw reason', () => {
    live.status.set({ ...BASE, lastFailure: { build: 'bbbbbbbbb', code: 'service-not-stopped', reason: 'Drey Service did not stop within 30 s', log: 'x.log', at: '' } });
    fixture.detectChanges();
    open();
    expect(root().textContent).toContain('Drey Service did not stop, so the switch was called off.');
    expect(root().textContent).not.toContain('within 30 s');
  });

  it('a stuck trial offers Clear trial and Reject; every switch control is off while a switch is on its way', () => {
    live.status.set({ ...TRIAL, self: 'aaaaaaaaa', trial: { ...TRIAL.trial!, state: 'starting' } });
    fixture.detectChanges();
    const clear = vi.spyOn(live, 'clear').mockResolvedValue(undefined);
    open();
    expect(Array.from(root().querySelectorAll<HTMLElement>('[data-live]')).map((r) => r.dataset['live'])).toEqual(['clear', 'reject', 'details']);
    live.pending.set(true);
    fixture.detectChanges();
    expect(root().querySelector<HTMLButtonElement>('[data-live="clear"]')?.disabled).toBe(true);
    expect(root().querySelector<HTMLButtonElement>('[data-live="reject"]')?.disabled).toBe(true);
    expect(root().textContent).toContain('A switch is on its way…');
    live.pending.set(false);
    fixture.detectChanges();
    root().querySelector<HTMLButtonElement>('[data-live="clear"]')?.click();
    expect(clear).toHaveBeenCalled();
  });

  it('Back names the previous build and what the switch changes; Details opens Settings → About', () => {
    live.status.set({ ...BASE, previous: 'ccccccccc', backKind: 'app-and-service' });
    fixture.detectChanges();
    const back = vi.spyOn(live, 'back').mockResolvedValue(undefined);
    const settings = vi.spyOn(TestBed.inject(SettingsTabService), 'open').mockImplementation(() => undefined);
    open();
    const row = root().querySelector<HTMLButtonElement>('[data-live="back"]');
    expect(row?.textContent).toContain('Back to build ccccccccc');
    expect(row?.textContent).toContain('App and service · waits for running work');
    row?.click();
    expect(back).toHaveBeenCalled();
    open();
    root().querySelector<HTMLButtonElement>('[data-live="details"]')?.click();
    expect(settings).toHaveBeenCalledWith('about');
  });
});
