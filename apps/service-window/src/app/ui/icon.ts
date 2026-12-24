import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName = 'restart' | 'stop' | 'start' | 'release' | 'minimize' | 'maximize' | 'close' | 'chevron-down' | 'plus';

/** The window's inline glyphs: 24-unit grid, 18 px at a 1.5 stroke (16 px for a chevron), the one make (req-727, req-730), as the boards draw them. */
@Component({
  selector: 'sw-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './icon.html',
  styleUrl: './icon.css',
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(18);
}
