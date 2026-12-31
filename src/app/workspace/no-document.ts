import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18nPipe } from '../i18n';
import { FirstPlugins } from './first-plugins';
import { WorkspaceService } from './workspace.service';

/**
 * The document area while nothing is open. Without a workspace it is where Drey starts: the one thing it needs, and the
 * two ways to give it, a folder that is there or a new one.
 */
@Component({
  selector: 'app-no-document',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FirstPlugins, I18nPipe],
  host: { '[class.first]': 'ws.missing()' },
  template: `
    @if (ws.missing()) {
      <p class="need">{{ 'workspace.first.need' | t }}</p>
      <div class="ways">
        <button type="button" class="btn primary" data-action="first-folder" (click)="ws.createInExisting()">{{ 'workspace.first.choose' | t }}</button>
        <button type="button" class="btn" data-action="first-new" (click)="ws.creating.set(true)">{{ 'workspace.first.new' | t }}</button>
      </div>
      <app-first-plugins />
    } @else {
      <p>{{ 'workspace.nothing_open' | t }}</p>
    }
  `,
  styleUrl: './no-document.css',
})
export class NoDocument {
  protected readonly ws = inject(WorkspaceService);
}
