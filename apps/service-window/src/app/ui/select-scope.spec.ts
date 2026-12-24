import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DemoServiceWindowApi } from '../api/demo-api';
import { SERVICE_WINDOW_API } from '../api/service-window-api';
import { App } from '../app';

async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

function ctrlA(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

async function openSession(): Promise<HTMLElement> {
  TestBed.configureTestingModule({ providers: [{ provide: SERVICE_WINDOW_API, useValue: new DemoServiceWindowApi() }] });
  const fixture = TestBed.createComponent(App);
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  const root = fixture.nativeElement as HTMLElement;
  await settle(fixture);
  root.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]?.click();
  await settle(fixture);
  Array.from(root.querySelectorAll<HTMLButtonElement>('.main'))
    .find((row) => row.textContent?.includes('Week 44'))
    ?.click();
  await settle(fixture);
  return root;
}

describe('Ctrl+A in the Service window (req-774)', () => {
  it('selects the stream view only, also before anything was clicked', async () => {
    const root = await openSession();
    const event = ctrlA(document.body);
    expect(event.defaultPrevented).toBe(true);
    const range = document.getSelection()!.getRangeAt(0);
    const pane = root.querySelector('[data-select-scope]')!;
    expect(range.commonAncestorContainer).toBe(pane);
    expect(range.endOffset).toBe(pane.childNodes.length);
    expect(pane.hasAttribute('tabindex')).toBe(true);
  });

  it('follows the last click and leaves the composer to the browser', async () => {
    const root = await openSession();
    root.querySelectorAll<HTMLButtonElement>('.sw-pill')[2]?.click();
    const pane = root.querySelector('[data-select-scope]') as HTMLElement;
    pane.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    const field = root.querySelector<HTMLInputElement>('input.field')!;
    field.focus();
    expect(ctrlA(field).defaultPrevented).toBe(false);
    field.blur();
    expect(ctrlA(document.body).defaultPrevented).toBe(true);
    expect(document.getSelection()!.getRangeAt(0).commonAncestorContainer).toBe(pane);
  });

  it('copies a full selection as one plain line per event', async () => {
    const root = await openSession();
    ctrlA(document.body);
    const pane = root.querySelector('[data-select-scope]')!;
    const data = new Map<string, string>();
    const event = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', { value: { setData: (k: string, v: string) => data.set(k, v) } });
    pane.dispatchEvent(event);
    const lines = data.get('text/plain')!.split('\n');
    expect(event.defaultPrevented).toBe(true);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toMatch(/^\d{2}:\d{2}:\d{2} \S+/);
  });
});
