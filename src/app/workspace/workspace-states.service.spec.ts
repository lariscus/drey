import { TestBed } from '@angular/core/testing';
import { WorkspaceStatesService, markOf } from './workspace-states.service';

describe('WorkspaceStatesService', () => {
  const states = (): WorkspaceStatesService => TestBed.inject(WorkspaceStatesService);

  it('knows no mark where no plugin reports', () => {
    expect(markOf(states().of('a'))).toBeNull();
    expect(states().line('a', 'running')).toBeNull();
  });

  it('puts what several plugins report together; what waits stands before what runs', () => {
    states().report('one', { a: { running: '2 tickets' }, b: { running: '' } });
    states().report('two', { a: { waiting: '1 question', running: '1 build' } });
    expect(markOf(states().of('a'))).toBe('waiting');
    expect(markOf(states().of('b'))).toBe('running');
    expect(states().line('a', 'running')).toBe('Running: 2 tickets, 1 build');
    expect(states().line('a', 'waiting')).toBe('Waiting for you: 1 question');
    expect(states().line('b', 'running')).toBe('Running');
  });

  it('replaces a plugin’s last report whole, and forgets it with the plugin', () => {
    states().report('one', { a: { running: '' }, b: { waiting: '' } });
    states().report('one', { b: { running: '' } });
    expect(markOf(states().of('a'))).toBeNull();
    expect(markOf(states().of('b'))).toBe('running');
    states().clear('one');
    expect(markOf(states().of('b'))).toBeNull();
  });
});
