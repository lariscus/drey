import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { KeybindingService } from '../keybindings';
import { DocKindRegistry } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import { TopicDrafts } from './topic-drafts';
import { TOPIC_DOC_KIND } from './topic-key';
import { TopicTabService } from './topic-tab.service';

describe('the topic page as a tab', () => {
  const addPluginDoc = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    addPluginDoc.mockClear();
    TestBed.configureTestingModule({
      providers: [{ provide: EditorService, useValue: { addPluginDoc, openDocs: signal([]) } }],
    });
    TestBed.inject(TopicTabService);
  });

  it('has one key per topic, however the tag was written, and comes back with the session', () => {
    const keys = TestBed.inject(KeybindingService);
    keys.run('topic.open', { tag: 'Garden' });
    keys.run('topic.open', { tag: '#garden' });
    TestBed.inject(DocKindRegistry).get(TOPIC_DOC_KIND)!.restore('topic://garden', null);
    expect(addPluginDoc.mock.calls).toEqual(Array(3).fill(['topic', 'topic://garden', '#garden']));
  });

  it('opens nothing without a topic', () => {
    TestBed.inject(KeybindingService).run('topic.open');
    expect(addPluginDoc).not.toHaveBeenCalled();
  });

  it('keeps the words of a closed tab, each topic its own', () => {
    const drafts = TestBed.inject(TopicDrafts);
    drafts.set('garden', 'Larch planks');
    drafts.set('garden/shed', 'Nails');
    drafts.set('garden/shed', '');
    expect([drafts.get('garden'), drafts.get('garden/shed'), drafts.get('toString')]).toEqual(['Larch planks', '', '']);
  });
});
