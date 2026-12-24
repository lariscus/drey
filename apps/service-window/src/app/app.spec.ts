import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SERVICE_WINDOW_API } from './api/service-window-api';
import { DemoServiceWindowApi } from './api/demo-api';
import { App } from './app';

async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function setup(): { api: DemoServiceWindowApi; root: HTMLElement; fixture: ReturnType<typeof TestBed.createComponent<App>> } {
  const api = new DemoServiceWindowApi();
  TestBed.configureTestingModule({ providers: [{ provide: SERVICE_WINDOW_API, useValue: api }] });
  const fixture = TestBed.createComponent(App);
  return { api, fixture, root: fixture.nativeElement as HTMLElement };
}

describe('Drey Service window', () => {
  it('renders the Components tab from the demo data', async () => {
    const { fixture, root } = setup();
    await settle(fixture);
    const text = root.textContent ?? '';
    expect(text).toContain('Running since 08:12');
    expect(text).toContain('Summaries');
    expect(text).toContain('Model A');
    expect(text).toContain('3 of 4');
    expect(text).toContain('summaries up, home');
    expect(text).toContain('Quit service');
    const gauges = Array.from(root.querySelectorAll('.srow'));
    expect(gauges.map((row) => [row.querySelectorAll('.seat').length, row.querySelectorAll('.seat.on').length])).toEqual([[2, 1], [1, 0], [3, 1], [2, 0]]);
    expect(gauges.map((row) => row.querySelector<HTMLElement>('.fill')?.style.width)).toEqual(['62%', '31%', '70%', undefined]);
    expect(gauges.map((row) => row.querySelector('.chip')?.className)).toEqual(['chip good', 'chip good', 'chip warn', 'chip']);
    expect(root.querySelectorAll('.grow-row')).toHaveLength(2);
  });

  it('restarts a component through the bridge', async () => {
    const { api, fixture, root } = setup();
    await settle(fixture);
    const button = root.querySelector<HTMLButtonElement>('button[aria-label="Restart Summaries"]');
    button?.click();
    expect(api.calls).toContain('component:summaries:restart');
  });

  it('shows the selected session on the Sessions tab and sends a message', async () => {
    const { api, fixture, root } = setup();
    await settle(fixture);
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]?.click();
    await settle(fixture);
    expect(root.textContent).toContain('2 sessions · 2 at night · 0 held');
    const rows = Array.from(root.querySelectorAll<HTMLButtonElement>('.main'));
    rows.find((row) => row.textContent?.includes('Week 44'))?.click();
    await settle(fixture);
    const text = root.textContent ?? '';
    expect(text).toContain('112k in (98k cached) · 4.1k out');
    expect(text).toContain('turn 3 · input 41k (38k cached) · output 1.4k');
    expect(text).toContain('This window shows the session’s raw output. Messages you send here are kept with the summary.');
    const input = root.querySelector<HTMLInputElement>('input.field')!;
    input.value = 'hello';
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle(fixture);
    expect(api.calls).toContain('run:summaries/S-20261101T1000-nut1:send:hello');
    expect(input.value).toBe('');
  });

  it('draws the Logs tab with the component filter', async () => {
    const { fixture, root } = setup();
    await settle(fixture);
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2]?.click();
    await settle(fixture);
    expect(root.textContent).toContain('All components');
    expect(root.textContent).toContain('2 of 5 places taken');
    const tabs = Array.from(root.querySelectorAll('sw-segmented')[0]?.querySelectorAll('[role="tab"]') ?? []);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['All components', 'Service', 'Index', 'Summaries', 'Mail']);
  });
});
