// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it } from 'vitest';
import { EditTargetService } from './edit-target.service';

describe('EditTargetService.selectionTick (req-490)', () => {
  let service: EditTargetService;
  const a = {} as EditorView;
  const b = {} as EditorView;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(EditTargetService);
  });

  it('counts a new target, its selection changes and its loss, never another surface', () => {
    const start = service.selectionTick();
    service.register(a);
    expect(service.selectionTick()).toBe(start + 1);
    service.register(a); // focus again: the same target, nothing changed
    service.selectionChanged(b); // not the target
    expect(service.selectionTick()).toBe(start + 1);
    service.selectionChanged(a);
    expect(service.selectionTick()).toBe(start + 2);
    service.unregister(a);
    expect(service.view).toBeNull();
    expect(service.selectionTick()).toBe(start + 3);
  });

  it('counts the target dropped by focus moving into a native field', () => {
    service.register(a);
    const before = service.selectionTick();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(service.view).toBeNull();
    expect(service.selectionTick()).toBe(before + 1);
    input.remove();
  });
});
