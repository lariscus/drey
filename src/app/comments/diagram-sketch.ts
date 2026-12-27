import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { DrawingView } from '../../../shared/drawing/drawing-view';

/** A drawing in plain lines, with what a change did to its parts in colour (req-832, ADR-0124). Its names are text. */
@Component({
  selector: 'app-diagram-sketch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './diagram-sketch.html',
  styleUrl: './diagram-sketch.css',
})
export class DiagramSketch {
  readonly view = input.required<DrawingView>();
  /** What the picture shows, for a reader who does not see it. */
  readonly name = input.required<string>();
}
