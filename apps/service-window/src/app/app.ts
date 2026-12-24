import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SelectAll } from './ui/select-scope';
import { ServiceStore } from './api/service-store';
import { ComponentsTab } from './components/components-tab';
import { LogsTab } from './shell/logs-tab';
import { TabStrip } from './shell/tab-strip';
import { TitleBar } from './shell/title-bar';
import { SessionsTab } from './sessions/sessions-tab';

/** The Drey Service window (req-165/166): title bar, tab strip, one of three tabs. */
@Component({
  selector: 'sw-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TitleBar, TabStrip, ComponentsTab, SessionsTab, LogsTab],
  host: {
    '(document:keydown)': 'selectAll.handle($event, document)',
    '(document:pointerdown)': 'selectAll.note($event.target)',
    '(document:focusin)': 'selectAll.note($event.target)',
  },
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly store = inject(ServiceStore);
  protected readonly selectAll = new SelectAll();
  protected readonly document = inject(DOCUMENT);

  constructor() {
    void this.store.start();
  }
}
