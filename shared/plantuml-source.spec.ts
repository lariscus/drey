import { describe, expect, it } from 'vitest';
import { firstSvg, isPlantUmlFence, isPlantUmlPath, plantUmlDocument } from './plantuml-source';

describe('plantuml-source (req-654c)', () => {
  it('knows PlantUML files and fences', () => {
    expect(isPlantUmlPath('docs/flow.puml')).toBe(true);
    expect(isPlantUmlPath('docs/Flow.PlantUML')).toBe(true);
    expect(isPlantUmlPath('docs/flow.puml.md')).toBe(false);
    expect(isPlantUmlFence('plantuml')).toBe(true);
    expect(isPlantUmlFence('PUML')).toBe(true);
    expect(isPlantUmlFence('mermaid')).toBe(false);
  });

  it('wraps a bare body in @startuml and leaves a full document alone', () => {
    expect(plantUmlDocument('A -> B\r\n')).toBe('@startuml\nA -> B\n@enduml\n');
    expect(plantUmlDocument('@startmindmap\n* root\n@endmindmap')).toBe('@startmindmap\n* root\n@endmindmap\n');
  });

  it('takes the first SVG of the output without the XML declaration', () => {
    expect(firstSvg('<?xml version="1.0"?><svg a="1"><g/></svg><svg b="2"></svg>')).toBe('<svg a="1"><g/></svg>');
    expect(firstSvg('no diagram')).toBeNull();
    expect(firstSvg('<svg unterminated')).toBeNull();
  });
});
