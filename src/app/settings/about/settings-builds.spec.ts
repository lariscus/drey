import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { LiveBuildsStatus } from '../../../../shared/ipc-api';
import { LiveBuildsService } from '../../live/live-builds.service';
import { SettingsBuilds } from './settings-builds';

const BASE: LiveBuildsStatus = {
  home: 'E:/projects/Drey-live',
  self: 'aaaaaaaaa',
  current: 'aaaaaaaaa',
  previous: 'ccccccccc',
  trial: null,
  rejected: [{ build: 'ddddddddd', reason: 'the board flickers', at: '', tickets: [], titles: ['Milestone 948 - x'] }],
  lastFailure: null,
  offer: { head: 'bbbbbbbbb', milestones: [950], titles: ['Milestone 950 - two'], kind: 'app-and-service', built: true },
  offerDiverged: null,
  offerError: null,
  slots: ['aaaaaaaaa', 'bbbbbbbbb', 'ccccccccc'],
  launcher: null,
  backKind: 'app',
  reopened: {},
};

/** req-1012: Settings → About → Builds, the detailed view. */
describe('SettingsBuilds', () => {
  let fixture: ComponentFixture<SettingsBuilds>;
  let live: LiveBuildsService;
  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const buttons = (): HTMLButtonElement[] => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));

  beforeEach(async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [SettingsBuilds] }).compileComponents();
    live = TestBed.inject(LiveBuildsService);
    vi.spyOn(live, 'refresh').mockResolvedValue(undefined);
    fixture = TestBed.createComponent(SettingsBuilds);
  });

  it('is hidden without a live home', () => {
    fixture.detectChanges();
    expect(text().trim()).toBe('');
  });

  it('lists the current build, the offer with Try, the previous build with Back, and a rejected build with no ticket', () => {
    live.status.set(BASE);
    fixture.detectChanges();
    expect(text()).toContain('aaaaaaaaa');
    expect(text()).toContain('bbbbbbbbb · App and service · waits for running work');
    expect(text()).toContain('Milestone 950 - two');
    expect(text()).toContain('Rejected, no ticket');
    expect(text()).toContain('ddddddddd: the board flickers');
    expect(text()).toContain('Milestone 948 - x');
    expect((fixture.nativeElement as HTMLElement).querySelector('.sc-ctl .sc-desc')).toBeNull(); // what is said stands under the name, not beside it
    const tryBuild = vi.spyOn(live, 'tryBuild').mockResolvedValue(undefined);
    const back = vi.spyOn(live, 'back').mockResolvedValue(undefined);
    buttons().find((b) => b.textContent?.trim() === 'Try')?.click();
    buttons().find((b) => b.textContent?.trim() === 'Back to previous')?.click();
    expect(tryBuild).toHaveBeenCalledWith('bbbbbbbbb');
    expect(back).toHaveBeenCalled();
  });

  it('in the build under trial: Accept is the primary action, Reject is quiet and asks why first', () => {
    live.status.set({ ...BASE, self: 'bbbbbbbbb', offer: null, trial: { build: 'bbbbbbbbb', from: 'aaaaaaaaa', startedAt: '', state: 'running', kind: 'app' } });
    fixture.detectChanges();
    const acceptButton = buttons().find((b) => b.textContent?.trim() === 'Accept');
    expect(acceptButton?.classList.contains('primary')).toBe(true);
    const rejectButton = buttons().find((b) => b.textContent?.trim() === 'Reject…');
    expect(rejectButton?.classList.contains('quiet')).toBe(true);
    const reject = vi.spyOn(live, 'reject').mockResolvedValue(undefined);
    rejectButton?.click();
    fixture.detectChanges();
    const area = (fixture.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('textarea');
    expect(area?.closest('.sc-text')).not.toBeNull();
    area!.value = 'slow';
    area!.dispatchEvent(new Event('input'));
    buttons().find((b) => b.textContent?.trim() === 'Reject and go back')?.click();
    expect(reject).toHaveBeenCalledWith('slow');
  });

  it('says when the newest gated build does not contain the current one, instead of offering nothing', () => {
    live.status.set({ ...BASE, offer: null, offerDiverged: 'eeeeeeeee' });
    fixture.detectChanges();
    expect(text()).toContain('The newest gated build eeeeeeeee does not contain the current one, so nothing is offered');
    live.status.set({ ...BASE, offer: null, offerError: 'git-failed' });
    fixture.detectChanges();
    expect(text()).toContain('The offer could not be read');
  });

  it('every switch is off while a launcher works', () => {
    live.status.set({ ...BASE, launcher: { pid: 7, command: 'try', at: '' } });
    fixture.detectChanges();
    expect(buttons().find((b) => b.textContent?.trim() === 'Try')?.disabled).toBe(true);
    expect(buttons().find((b) => b.textContent?.trim() === 'Back to previous')?.disabled).toBe(true);
    expect(text()).toContain('A switch is on its way…');
  });
});
