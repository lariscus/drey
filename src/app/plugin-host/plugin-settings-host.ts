import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import type { PluginSettingsPageContrib } from '../../../shared/plugin-api/renderer';
import { LogService } from '../services/log.service';

/**
 * Renders one plugin-contributed Settings page: a plain `<div>` the
 * plugin's `mount(el)` fills. Plugin pages save immediately through their
 * own `api.settings` (ADR-0044 rule 3) — the surrounding Settings draft /
 * Save / Discard flow does not see them.
 *
 * The host draws the same frame a core pane has — the page title (the
 * contribution's `label`) and its optional `description` — and the plugin
 * fills the column below. Frame and form vocabulary come from the one
 * global Settings stylesheet (`src/app/settings/settings-ui.css`, scoped
 * under the dialog's `.settings-ui`), so imperative plugin DOM is styled
 * like a core pane with no encapsulation tricks; author guide
 * `plugins/authoring/settings.md`.
 *
 * The mount tracks the `contrib` input, not just the first render: every
 * plugin page renders through THIS one component class, so Angular reuses
 * the instance when the user switches between two plugin pages (e.g. the
 * assistant plugin's "Assistant" and "Actions"), and the outgoing page's
 * cleanup must run before the incoming one fills the div.
 */
@Component({
  selector: 'app-plugin-settings-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    style: 'display: block',
    '[attr.data-settings-section]': "mode() === 'section' ? contrib().id : null",
  },
  template: `
    @if (mode() === 'section') {
      <h3 class="sc-head"><span>{{ contrib().label }}</span></h3>
    } @else {
      <header class="pane-head">
        <h2>{{ contrib().label }}</h2>
        @if (contrib().description; as description) {
          <p class="pane-description">{{ description }}</p>
        }
      </header>
    }
    <div
      #body
      class="plugin-settings-body"
      [class.pane]="mode() === 'page'"
    ></div>
  `,
})
export class PluginSettingsHost {
  private readonly log = inject(LogService);

  /** The plugin's page contribution. */
  readonly contrib = input.required<PluginSettingsPageContrib>();
  /**
   * `page`: the page frame (title, description, the column). `section`: a small
   * plugin's part of Settings → Panels and plugins (SDK 1.87 `placement: 'plugins'`)
   * -- the plugin's name as the section head, then what `mount` builds.
   */
  readonly mode = input<'page' | 'section'>('page');

  private readonly body = viewChild.required<ElementRef<HTMLElement>>('body');

  constructor() {
    const destroyRef = inject(DestroyRef);
    let dispose: (() => void) | undefined;

    effect(() => {
      const contrib = this.contrib();
      const host = this.body().nativeElement;
      // The page's own code runs untracked: a signal it reads must not mount it again.
      try {
        untracked(() => dispose?.());
      } catch (error) {
        this.log.record('error', `plugin settings page dispose failed: ${String(error)}`);
      }
      dispose = undefined;
      host.textContent = '';
      try {
        dispose = untracked(() => contrib.mount(host)) ?? undefined;
      } catch (error) {
        this.log.record(
          'error',
          `plugin settings page "${contrib.id}" mount failed: ${String(error)}`,
        );
      }
    });

    destroyRef.onDestroy(() => {
      try {
        dispose?.();
      } catch (error) {
        this.log.record('error', `plugin settings page dispose failed: ${String(error)}`);
      }
    });
  }
}
