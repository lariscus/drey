import { Injectable, inject } from '@angular/core';
import { stepWindowZoom } from '../../../shared/app-config';
import { SettingsService } from './settings.service';

/**
 * The one zoom of the app (req-475): Ctrl + / Ctrl - / Ctrl 0 and the View
 * menu's Zoom in / Zoom out / Actual size step the window's zoom factor
 * through Chromium's zoom levels (`WINDOW_ZOOM_STEPS`). The value lives in
 * `appearance.zoom` of the app config; `AppearanceService` sends it to main
 * (`webContents.setZoomFactor`), which also re-applies it on every load.
 *
 * Ctrl+wheel and the touchpad pinch do nothing (owner: far too sensitive):
 * this service swallows Chromium's Ctrl+wheel page zoom window-wide, main
 * pins the pinch (`setVisualZoomLevelLimits(1, 1)`). The guard only calls
 * `preventDefault`, so a surface with a wheel zoom of its own (the image
 * viewer) still sees the event.
 */
@Injectable({ providedIn: 'root' })
export class WindowZoomService {
  private readonly settings = inject(SettingsService);

  /** The current zoom factor; 1 = 100%. */
  readonly zoom = this.settings.appearanceZoom;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('wheel', blockWheelZoom, { passive: false, capture: true });
    }
  }

  zoomIn(): void {
    void this.settings.setAppearanceZoom(stepWindowZoom(this.zoom(), 'in'));
  }

  zoomOut(): void {
    void this.settings.setAppearanceZoom(stepWindowZoom(this.zoom(), 'out'));
  }

  reset(): void {
    void this.settings.setAppearanceZoom(1);
  }
}

function blockWheelZoom(event: WheelEvent): void {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
  }
}
