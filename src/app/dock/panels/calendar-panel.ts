import { ChangeDetectionStrategy, Component } from '@angular/core';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { Calendar } from '../../calendar/calendar';

/**
 * "Calendar" dock panel -- hosts the mini-calendar, whose month row takes
 * the place of the panel title (`headerReplacesTitle` on the descriptor).
 */
@Component({
  selector: 'app-calendar-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Calendar],
  template: `<app-calendar frameId="calendar" />`,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class CalendarPanel {}
