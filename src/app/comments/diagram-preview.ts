// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { isPlantUmlPath } from '../../../shared/plantuml-source';
import { PlantUmlView } from '../editor/plantuml-view/plantuml-view';
import { sketchDiagram } from './diagram-sketch';

/**
 * One side of a diagram change card (req-654, board req-654 5): a draw.io
 * diagram as a plain sketch of its boxes and edges, PlantUML rendered by the
 * installed jar when it can be (req-654c, else its source), a diagram the
 * sketch cannot read as its source.
 */
@Component({
  selector: 'app-diagram-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PlantUmlView],
  templateUrl: './diagram-preview.html',
  styleUrl: './diagram-preview.css',
})
export class DiagramPreview {
  readonly path = input.required<string>();
  readonly content = input.required<string>();

  /** The other side of the card: boxes whose label it lacks are drawn as new. */
  readonly against = input<string | null>(null);

  protected readonly plantUml = computed(() => isPlantUmlPath(this.path()));
  protected readonly sketch = computed(() => (this.plantUml() ? null : sketchDiagram(this.content())));
  protected readonly added = computed<ReadonlySet<string>>(() => {
    const against = this.against();
    const other = against === null ? null : sketchDiagram(against);
    const before = new Set(other?.boxes.map((b) => b.label) ?? []);
    return other === null ? new Set() : new Set((this.sketch()?.boxes ?? []).map((b) => b.label).filter((l) => !before.has(l)));
  });
}
