import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import type { ShownVersion } from '../../../../shared/own-versions';
import { I18nPipe } from '../../i18n';
import { UpdateService } from '../../services/update.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { titleOf } from './settings-own-versions';

/** The card *Kept versions* (ADR-0165): the one that runs, and the last one that worked. */
@Component({
  selector: 'app-settings-kept-versions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  template: `
    @if (update.own(); as own) {
      <app-set-card [title]="'settings.updates.own.kept' | t" section="kept-versions">
        <app-set-row [label]="own.running.label" [description]="title(own.running)">
          @if (!own.runningWorked) {
            <button type="button" class="ghost" (click)="update.acceptOwn()">{{ 'settings.updates.own.mark' | t }}</button>
          }
          <span class="sc-desc">{{ (own.runningWorked ? 'settings.updates.own.running_worked' : 'settings.updates.own.running') | t }}</span>
        </app-set-row>
        @if (own.worked; as worked) {
          <app-set-row [label]="worked.label" [description]="title(worked)">
            <span class="sc-desc">{{ 'settings.updates.own.taken_over' | t }}</span>
          </app-set-row>
        }
      </app-set-card>
    }
  `,
})
export class SettingsKeptVersions {
  protected readonly update = inject(UpdateService);

  protected title(version: ShownVersion): string {
    return titleOf(version);
  }
}
