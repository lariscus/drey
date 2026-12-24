/**
 * PlantUML source helpers both sides share (req-654c). Pure.
 */

/** A PlantUML file: `.puml` or `.plantuml` (case-insensitive). */
export function isPlantUmlPath(path: string): boolean {
  return /\.(puml|plantuml)$/i.test(path);
}

/** A fence language that renders as PlantUML: `plantuml` or `puml`. */
export function isPlantUmlFence(lang: string): boolean {
  const l = lang.toLowerCase();
  return l === 'plantuml' || l === 'puml';
}

/**
 * The source as PlantUML reads it: a fence body usually omits the
 * `@startuml` / `@enduml` pair, so a source without any `@start…` line is
 * wrapped in it. A source that has one (any diagram type: `@startmindmap`,
 * `@startgantt`, …) is passed as it is. Line ends become `\n`.
 */
export function plantUmlDocument(source: string): string {
  const text = source.replace(/\r\n?/g, '\n').trim();
  if (/^\s*@start\w+/m.test(text)) {
    return `${text}\n`;
  }
  return `@startuml\n${text}\n@enduml\n`;
}

/**
 * The first `<svg>…</svg>` element of PlantUML's output, without the XML
 * declaration in front of it; `null` when the output holds none. PlantUML
 * writes one SVG per diagram, so a source with two diagrams shows the first.
 */
export function firstSvg(output: string): string | null {
  const start = output.search(/<svg[\s>]/i);
  if (start < 0) {
    return null;
  }
  const end = output.indexOf('</svg>', start);
  if (end < 0) {
    return null;
  }
  return output.slice(start, end + '</svg>'.length);
}
