// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { PlantUmlOutcome } from '@markdown-surface/live-preview';
import { PlantUmlService } from '../services/plantuml.service';
import { DiagramPreview } from './diagram-preview';

describe('DiagramPreview (req-654, req-654c)', () => {
  const sources: string[] = [];

  beforeEach(() => {
    sources.length = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PlantUmlService,
          useValue: {
            render: (source: string) => {
              sources.push(source);
              return { outcome: new Promise<PlantUmlOutcome>(() => undefined), cancel: () => undefined };
            },
          },
        },
      ],
    });
  });

  function mount(path: string, content: string): HTMLElement {
    const fixture = TestBed.createComponent(DiagramPreview);
    fixture.componentRef.setInput('path', path);
    fixture.componentRef.setInput('content', content);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('draws a .puml side through the PlantUML renderer', () => {
    const root = mount('docs/flow.puml', '@startuml\nA -> B\n@enduml');
    expect(root.querySelector('app-plantuml-view')).not.toBeNull();
    expect(sources).toEqual(['@startuml\nA -> B\n@enduml']);
  });

  it('keeps the sketch for a draw.io side and never asks the renderer', () => {
    const root = mount('docs/flow.drawio', '<mxfile><diagram><mxGraphModel><root/></mxGraphModel></diagram></mxfile>');
    expect(root.querySelector('app-plantuml-view')).toBeNull();
    expect(sources).toEqual([]);
  });
});
