import { TestBed } from '@angular/core/testing';
import { EditorPrefsService } from './editor-prefs.service';

/** The formatting strip is off unless pinned (req-728), and a stored choice is kept. */
describe('EditorPrefsService', () => {
  beforeEach(() => {
    localStorage.removeItem('drey.editor');
  });

  afterEach(() => {
    localStorage.removeItem('drey.editor');
  });

  it('has the strip off on a machine that never moved the switch, and stores nothing until it is moved', () => {
    expect(TestBed.inject(EditorPrefsService).toolbar()).toBe(false);
    expect(localStorage.getItem('drey.editor')).toBeNull();
  });

  it('keeps a stored choice: pinned stays pinned, released stays released', () => {
    for (const choice of [true, false]) {
      TestBed.resetTestingModule();
      localStorage.setItem('drey.editor', JSON.stringify({ toolbar: choice }));
      expect(TestBed.inject(EditorPrefsService).toolbar(), String(choice)).toBe(choice);
    }
  });

  it('pins and releases, and stores each turn beside the other preferences', () => {
    localStorage.setItem('drey.editor', JSON.stringify({ defaultMode: 'source' }));
    const prefs = TestBed.inject(EditorPrefsService);
    prefs.toggleToolbar();
    expect(prefs.toolbar()).toBe(true);
    prefs.toggleToolbar();
    expect(prefs.toolbar()).toBe(false);
    expect(JSON.parse(localStorage.getItem('drey.editor')!)).toEqual({ defaultMode: 'source', toolbar: false });
  });

  it('has the line numbers off for notes and on for source files, and stores a switched-off source choice', () => {
    const prefs = TestBed.inject(EditorPrefsService);
    expect(prefs.lineNumbers()).toBe(false);
    expect(prefs.sourceLineNumbers()).toBe(true);
    expect(localStorage.getItem('drey.editor')).toBeNull();
    prefs.toggleSourceLineNumbers();
    expect(prefs.sourceLineNumbers()).toBe(false);
    expect(JSON.parse(localStorage.getItem('drey.editor')!)).toEqual({ sourceLineNumbers: false });
    TestBed.resetTestingModule();
    const again = TestBed.inject(EditorPrefsService);
    expect(again.sourceLineNumbers()).toBe(false);
    expect(again.lineNumbers()).toBe(false);
  });

  it('shows the comments and changes in Simple markup on a machine that never chose, and keeps a stored choice (req-831)', () => {
    expect(TestBed.inject(EditorPrefsService).reviewMarkup()).toBe('simple');
    for (const choice of ['all', 'hidden'] as const) {
      TestBed.resetTestingModule();
      localStorage.setItem('drey.editor', JSON.stringify({ reviewMarkup: choice }));
      expect(TestBed.inject(EditorPrefsService).reviewMarkup()).toBe(choice);
    }
    // A stored word that is not one of the three is no choice.
    TestBed.resetTestingModule();
    localStorage.setItem('drey.editor', JSON.stringify({ reviewMarkup: 'original' }));
    expect(TestBed.inject(EditorPrefsService).reviewMarkup()).toBe('simple');
  });

  it('sets the markup and stores it beside the other preferences', () => {
    localStorage.setItem('drey.editor', JSON.stringify({ lineNumbers: true }));
    const prefs = TestBed.inject(EditorPrefsService);
    prefs.setReviewMarkup('hidden');
    expect(prefs.reviewMarkup()).toBe('hidden');
    prefs.setReviewMarkup('all');
    expect(prefs.reviewMarkup()).toBe('all');
    expect(JSON.parse(localStorage.getItem('drey.editor')!)).toEqual({ lineNumbers: true, reviewMarkup: 'all' });
  });
});
