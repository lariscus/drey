/**
 * What the Blender panel lists as properties (req-638, board open point 3): every
 * simple property the scene reports, the ones the project file's `props`
 * names first, in its order, with its labels, descriptions and choices; the
 * rest under *Other* with their raw names. Pure.
 */
import type { PropSchema, PropType } from './project-file';

export interface ReportedProp {
  readonly name: string;
  readonly type: PropType;
  readonly label: string;
  readonly description: string;
  readonly value: boolean | number | string;
  readonly items?: readonly string[];
  /** The enum items' names as Blender shows them, in the order of `items`. */
  readonly item_names?: readonly string[];
}

export interface PropRow {
  readonly name: string;
  readonly type: PropType;
  readonly label: string;
  readonly description: string;
  readonly value: boolean | number | string;
  readonly items: readonly string[];
  /** What each item reads as on screen (Blender's name, else the identifier). */
  readonly itemLabels: readonly string[];
  readonly group: 'project' | 'other';
}

function labelsOf(prop: ReportedProp): string[] {
  const items = prop.items ?? [];
  return items.map((item, index) => prop.item_names?.[index] ?? item);
}

export function propRows(reported: readonly ReportedProp[], schema: readonly PropSchema[]): PropRow[] {
  const byName = new Map(reported.map((p) => [p.name, p]));
  const rows: PropRow[] = [];
  for (const spec of schema) {
    const prop = byName.get(spec.name);
    if (prop === undefined) {
      continue; // named in the file, absent in this scene
    }
    rows.push({
      name: prop.name,
      type: prop.type,
      label: spec.label ?? prop.label,
      description: spec.description ?? prop.description,
      value: prop.value,
      items: prop.items !== undefined && prop.items.length > 0 ? prop.items : spec.values,
      itemLabels: prop.items !== undefined && prop.items.length > 0 ? labelsOf(prop) : spec.values,
      group: 'project',
    });
    byName.delete(spec.name);
  }
  for (const prop of byName.values()) {
    rows.push({ name: prop.name, type: prop.type, label: prop.label === '' ? prop.name : prop.label, description: prop.description, value: prop.value, items: prop.items ?? [], itemLabels: labelsOf(prop), group: schema.length === 0 ? 'project' : 'other' });
  }
  return rows;
}
