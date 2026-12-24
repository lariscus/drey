import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SettingsService } from './settings.service';
import { WindowZoomService } from './window-zoom.service';

/** A stand-in for `SettingsService`: the zoom signal plus a setter that echoes into it. */
function fakeSettings() {
  const zoom = signal(1);
  const calls: number[] = [];
  const service = {
    appearanceZoom: zoom.asReadonly(),
    setAppearanceZoom: (next: number) => {
      calls.push(next);
      zoom.set(next);
      return Promise.resolve();
    },
  } as unknown as SettingsService;
  return { service, zoom, calls };
}

describe('WindowZoomService (req-475)', () => {
  let settings: ReturnType<typeof fakeSettings>;
  let zoom: WindowZoomService;

  beforeEach(() => {
    settings = fakeSettings();
    TestBed.configureTestingModule({ providers: [{ provide: SettingsService, useValue: settings.service }] });
    zoom = TestBed.inject(WindowZoomService);
  });

  it('steps the window zoom through Chromium levels and resets to 100%', () => {
    zoom.zoomIn();
    zoom.zoomIn();
    expect(settings.zoom()).toBe(1.25);
    zoom.zoomOut();
    zoom.zoomOut();
    zoom.zoomOut();
    expect(settings.zoom()).toBe(0.9);
    zoom.reset();
    expect(settings.calls.at(-1)).toBe(1);
  });

  it('swallows Ctrl+wheel window-wide, so the gesture zooms nothing', () => {
    const ctrl = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true });
    window.dispatchEvent(ctrl);
    expect(ctrl.defaultPrevented).toBe(true);
    const plain = new WheelEvent('wheel', { deltaY: -100, cancelable: true });
    window.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(settings.calls).toEqual([]);
  });
});
