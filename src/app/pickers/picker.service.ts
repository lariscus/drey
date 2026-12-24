/**
 * The drawn pickers as one injectable (req-471): the Settings pages call
 * it, the plugin host hands it to plugins as `ui.pickDate` / `ui.pickColor`.
 * The pickers load on first use (a lazy chunk), so they cost the initial
 * bundle nothing; the returned close function works before they arrive.
 */
import { Injectable, inject } from '@angular/core';
import type { ColorPickerOptions, DatePickerOptions } from '../../../shared/plugin-api/renderer';
import { I18nService } from '../i18n';
import { createIconElement } from '../icons/icon';
import { OverlayGuardService } from '../services/overlay-guard.service';
import type { PickerDeps } from './date-picker';

@Injectable({ providedIn: 'root' })
export class PickerService {
  private readonly i18n = inject(I18nService);
  private readonly overlays = inject(OverlayGuardService);

  /** Opens the date picker; returns its close function. */
  pickDate(options: DatePickerOptions): () => void {
    return this.lazily(async () => (await import('./date-picker')).openDatePicker(this.deps(), options));
  }

  /** Opens the colour picker; returns its close function. */
  pickColor(options: ColorPickerOptions): () => void {
    return this.lazily(async () => (await import('./color-picker')).openColorPicker(this.deps(), options));
  }

  /** The pickers' stylesheet (`pickers.css`, built with `inject: false`), linked once. */
  private stylesheet: Promise<void> | null = null;

  private loadStylesheet(): Promise<void> {
    this.stylesheet ??= new Promise<void>((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'pickers.css';
      link.addEventListener('load', () => resolve());
      link.addEventListener('error', () => resolve());
      document.head.append(link);
    });
    return this.stylesheet;
  }

  /** Runs `open` once its module and the stylesheet are loaded, unless closed before. */
  private lazily(open: () => Promise<() => void>): () => void {
    let closed = false;
    let close: (() => void) | null = null;
    void this.loadStylesheet()
      .then(() => (closed ? null : open()))
      .then((closeIt) => {
        if (closeIt === null) {
          return;
        }
        if (closed) {
          closeIt();
        } else {
          close = closeIt;
        }
      });
    return () => {
      closed = true;
      close?.();
    };
  }

  private deps(): PickerDeps {
    return {
      t: (key, params) => this.i18n.t(key, params),
      locale: this.i18n.locale,
      icon: (name) => createIconElement(name),
      holdOverlay: () => this.overlays.acquire(),
    };
  }
}
