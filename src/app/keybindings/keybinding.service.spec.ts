import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { KeybindingService } from './keybinding.service';
import { matchesChord, parseChord } from './command';
import { chordProblem } from '../../../shared/keybindings';

describe('parseChord / matchesChord', () => {
  it('parses Mod / Ctrl / Cmd as the one "mod" flag', () => {
    expect(parseChord('Mod+Shift+F')).toEqual({ mod: true, shift: true, alt: false, key: 'f' });
    expect(parseChord('Ctrl+K')).toEqual({ mod: true, shift: false, alt: false, key: 'k' });
    expect(parseChord('Cmd+Alt+P')).toEqual({ mod: true, shift: false, alt: true, key: 'p' });
  });

  it('matches an event only when every modifier and the key line up', () => {
    const chord = parseChord('Mod+Shift+F');
    expect(
      matchesChord(
        new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true }),
        chord,
      ),
    ).toBe(true);
    expect(
      matchesChord(
        new KeyboardEvent('keydown', { key: 'f', metaKey: true, shiftKey: true }),
        chord,
      ),
    ).toBe(true);
    expect(matchesChord(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }), chord)).toBe(
      false,
    );
    expect(
      matchesChord(
        new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, shiftKey: true }),
        chord,
      ),
    ).toBe(false);
  });
});

describe('KeybindingService', () => {
  let service: KeybindingService;

  beforeEach(() => {
    service = TestBed.inject(KeybindingService);
  });

  function press(init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true });
    window.dispatchEvent(event);
    return event;
  }

  function click(button: number): MouseEvent {
    const event = new MouseEvent('mouseup', { button, bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    return event;
  }

  it('lets F6 and Shift+F6 out of a terminal, and keeps the other chords for the program', () => {
    const terminal = document.createElement('div');
    terminal.setAttribute('data-drey-terminal', '');
    const input = terminal.appendChild(document.createElement('textarea'));
    document.body.append(terminal);
    const ran: string[] = [];
    for (const [id, keybinding] of [['pane.focusNext', 'F6'], ['pane.focusPrev', 'Shift+F6'], ['t.save', 'Mod+S']] as const) {
      service.register({ id, label: id, keybinding, run: () => void ran.push(id) });
    }
    for (const init of [{ key: 'F6' }, { key: 'F6', shiftKey: true }, { key: 's', ctrlKey: true }]) {
      input.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
    }
    expect(ran).toEqual(['pane.focusNext', 'pane.focusPrev']);
    terminal.remove();
  });

  it('renders what a chord opened before the next key is read', () => {
    const app = TestBed.inject(ApplicationRef);
    const steps: string[] = [];
    vi.spyOn(app, 'tick').mockImplementation(() => void steps.push('rendered'));
    service.register({ id: 't.open', label: 'Open', keybinding: 'Mod+Alt+Q', run: () => void steps.push('ran') });
    press({ key: 'q', ctrlKey: true, altKey: true });
    expect(steps).toEqual(['ran', 'rendered']);
  });

  it('runs a command on its further default chords too, until the user rebinds it (req-475)', () => {
    let runs = 0;
    service.register({
      id: 't.zoom',
      label: 'Zoom in',
      keybinding: 'Mod++',
      alsoBound: ['Mod+=', 'Mod+Shift++'],
      run: () => runs++,
    });
    press({ key: '+', ctrlKey: true });
    press({ key: '=', ctrlKey: true });
    press({ key: '+', ctrlKey: true, shiftKey: true });
    expect(runs).toBe(3);
    // Listed with its one chord only.
    expect(service.chordFor('t.zoom')).toBe('Mod++');

    service.setOverrides({ 't.zoom': 'Mod+Alt+9' });
    press({ key: '=', ctrlKey: true });
    press({ key: '+', ctrlKey: true });
    expect(runs).toBe(3);
    service.setOverrides({});
  });

  it('keeps a hidden command out of every list and every chord, and runs it by id (SDK 1.177)', () => {
    let ran: unknown = null;
    service.register({ id: 'x.hidden', label: 'Hidden', keybinding: 'Mod+Shift+H', hidden: true, run: (payload) => (ran = payload) });
    expect(service.all().map((command) => command.id)).not.toContain('x.hidden');
    expect(press({ key: 'H', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(false);
    expect(ran).toBeNull();
    service.run('x.hidden', { runId: 'r1' });
    expect(ran).toEqual({ runId: 'r1' });
  });

  it('runs a registered command on its chord and swallows the event', () => {
    let runs = 0;
    service.register({ id: 't.a', label: 'A', keybinding: 'Mod+Shift+F', run: () => runs++ });

    const event = press({ key: 'f', ctrlKey: true, shiftKey: true });

    expect(runs).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('says whether a command is there to run, for as long as it is registered', () => {
    const command = { id: 't.has', label: 'H', run: () => undefined };
    expect(service.has('t.has')).toBe(false);
    service.register(command);
    expect(service.has('t.has')).toBe(true);
    service.unregister(command);
    expect(service.has('t.has')).toBe(false);
  });

  it('ignores an unregistered chord', () => {
    let runs = 0;
    service.register({ id: 't.b', label: 'B', keybinding: 'Mod+Shift+F', run: () => runs++ });

    press({ key: 'f', ctrlKey: true }); // no shift

    expect(runs).toBe(0);
  });

  it('a second command under a taken id is refused and named; the earlier one stays', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const calls: string[] = [];
    const second = { id: 't.c', label: 'C', keybinding: 'Mod+K', mouseButton: 3 as const, run: () => calls.push('second') };
    service.register({ id: 't.c', label: 'C', keybinding: 'Mod+J', run: () => calls.push('first') });
    service.register(second);

    press({ key: 'k', ctrlKey: true });
    click(3);
    press({ key: 'j', ctrlKey: true });
    expect(calls).toEqual(['first']);
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('"t.c"'), '');

    service.unregister(second); // the refused one takes nothing with it
    expect(service.has('t.c')).toBe(true);
    warned.mockRestore();
  });

  it('an id is free again once its command is gone', () => {
    const calls: string[] = [];
    const first = { id: 't.i', label: 'I', keybinding: 'Mod+Alt+6', run: () => calls.push('first') };
    service.register(first);
    service.unregister(first);
    service.register({ id: 't.i', label: 'I', run: () => calls.push('second') });

    expect(press({ key: '6', ctrlKey: true, altKey: true }).defaultPrevented).toBe(false);
    service.run('t.i');
    expect(calls).toEqual(['second']);
  });

  it('run(id) invokes a command directly', () => {
    let ran = false;
    service.register({ id: 't.d', label: 'D', run: () => (ran = true) });
    service.run('t.d');
    expect(ran).toBe(true);
  });

  it('run(id, payload) passes the payload through to the command', () => {
    let received: unknown = 'nothing';
    service.register({ id: 't.e', label: 'E', run: (payload) => (received = payload) });
    service.run('t.e', { tag: 'sailing' });
    expect(received).toEqual({ tag: 'sailing' });
  });

  it('run() on an unknown id is a no-op', () => {
    expect(() => service.run('no.such.id', { whatever: true })).not.toThrow();
  });

  it('runs a command on its bound mouse side button and swallows the event', () => {
    let runs = 0;
    service.register({ id: 't.f', label: 'F', mouseButton: 3, run: () => runs++ });

    const event = click(3);

    expect(runs).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('a mouse-bound command without a keybinding fires on every press', () => {
    let runs = 0;
    service.register({ id: 't.g', label: 'G', mouseButton: 4, run: () => runs++ });

    click(4);
    click(4);

    expect(runs).toBe(2);
  });

  it('ignores mouse buttons no command is bound to', () => {
    let runs = 0;
    service.register({ id: 't.h', label: 'H', mouseButton: 4, run: () => runs++ });

    const left = click(0);
    const middle = click(1);
    click(3);

    expect(runs).toBe(0);
    expect(left.defaultPrevented).toBe(false);
    expect(middle.defaultPrevented).toBe(false);
  });

  it('swallows the mousedown of a bound side button so the caret never moves', () => {
    let runs = 0;
    service.register({ id: 't.j', label: 'J', mouseButton: 3, run: () => runs++ });

    // A stand-in for an editor listener (e.g. CodeMirror's caret placement)
    // on the event's original target path -- it must never see the press.
    let reachedTarget = false;
    const probe = () => (reachedTarget = true);
    document.body.addEventListener('mousedown', probe);
    const press = new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true });
    document.body.dispatchEvent(press);
    document.body.removeEventListener('mousedown', probe);

    expect(reachedTarget).toBe(false);
    expect(press.defaultPrevented).toBe(true);
    expect(runs).toBe(0); // the command itself still waits for mouseup
  });

  it('runs a command on the user\'s chord instead of its default', () => {
    let runs = 0;
    service.register({ id: 't.o1', label: 'O1', keybinding: 'Mod+Alt+1', run: () => runs++ });
    service.setOverrides({ 't.o1': 'Mod+Alt+2' });

    press({ key: '1', ctrlKey: true, altKey: true });
    expect(runs).toBe(0);
    press({ key: '2', ctrlKey: true, altKey: true });
    expect(runs).toBe(1);
    expect(service.chordFor('t.o1')).toBe('Mod+Alt+2');
    expect(service.defaultChord('t.o1')).toBe('Mod+Alt+1');
    expect(service.hint('t.o1')).toBe('Ctrl Alt 2');
  });

  it('a null override leaves the command without a shortcut', () => {
    let runs = 0;
    service.register({ id: 't.o2', label: 'O2', keybinding: 'Mod+Alt+3', run: () => runs++ });
    service.setOverrides({ 't.o2': null });

    press({ key: '3', ctrlKey: true, altKey: true });

    expect(runs).toBe(0);
    expect(service.hint('t.o2')).toBe('');
    expect(service.all().find((c) => c.id === 't.o2')?.keybinding).toBeUndefined();
  });

  it('an override registered before its command applies when the command arrives', () => {
    let runs = 0;
    service.setOverrides({ 't.o3': 'Mod+Alt+4' });
    service.register({ id: 't.o3', label: 'O3', run: () => runs++ });

    press({ key: '4', ctrlKey: true, altKey: true });

    expect(runs).toBe(1);
  });

  it('the user\'s chord wins over another command\'s default with the same keys', () => {
    const calls: string[] = [];
    service.register({ id: 't.o4', label: 'O4', keybinding: 'Mod+Alt+5', run: () => calls.push('default') });
    service.register({ id: 't.o5', label: 'O5', run: () => calls.push('chosen') });
    service.setOverrides({ 't.o5': 'Mod+Alt+5' });

    press({ key: '5', ctrlKey: true, altKey: true });

    expect(calls).toEqual(['chosen']);
  });

  it('a global command never fires in-window — the press comes back from main (SDK 1.37)', () => {
    let runs = 0;
    service.register({
      id: 't.gl1',
      label: 'GL1',
      keybinding: 'Mod+Alt+T',
      global: true,
      run: () => runs++,
    });

    const event = press({ key: 't', ctrlKey: true, altKey: true });

    expect(runs).toBe(0); // not swallowed either: no in-window binding exists
    expect(event.defaultPrevented).toBe(false);
    service.run('t.gl1'); // the pushed press runs it, once
    expect(runs).toBe(1);
  });

  it('globalChords lists the global commands with the chord in effect', () => {
    service.register({
      id: 't.gl2',
      label: 'GL2',
      keybinding: 'Mod+Alt+T',
      global: true,
      run: () => {},
    });
    service.register({ id: 't.gl3', label: 'GL3', keybinding: 'Mod+J', run: () => {} });

    expect(service.globalChords()).toEqual([{ id: 't.gl2', chord: 'Mod+Alt+T' }]);

    service.setOverrides({ 't.gl2': 'Mod+Alt+R' });
    expect(service.globalChords()).toEqual([{ id: 't.gl2', chord: 'Mod+Alt+R' }]);

    service.setOverrides({ 't.gl2': null }); // no chord left: out of the list
    expect(service.globalChords()).toEqual([]);
  });

  it('reports a global chord that did not register, and clears it when main succeeds', () => {
    service.register({
      id: 't.gl4',
      label: 'GL4',
      keybinding: 'Mod+Alt+T',
      global: true,
      run: () => {},
    });

    expect(service.globalRegistrationFailed('t.gl4')).toBe(false); // no status yet
    service.setGlobalStatuses([{ id: 't.gl4', chord: 'Mod+Alt+T', registered: false }]);
    expect(service.globalRegistrationFailed('t.gl4')).toBe(true);
    expect(service.globalRegistrationFailed('t.other')).toBe(false);

    service.setGlobalStatuses([{ id: 't.gl4', chord: 'Mod+Alt+T', registered: true }]);
    expect(service.globalRegistrationFailed('t.gl4')).toBe(false);
  });

  it('matches nothing while paused, and again once resumed', () => {
    let runs = 0;
    service.register({ id: 't.o7', label: 'O7', keybinding: 'Mod+Alt+7', run: () => runs++ });

    const resume = service.pause();
    press({ key: '7', ctrlKey: true, altKey: true });
    expect(runs).toBe(0);
    resume();
    resume(); // idempotent
    press({ key: '7', ctrlKey: true, altKey: true });
    expect(runs).toBe(1);
  });

  it('titled() appends the chord to a tooltip only when there is one', () => {
    service.register({ id: 't.o8', label: 'O8', keybinding: 'Mod+G', run: () => {} });
    service.register({ id: 't.o9', label: 'O9', run: () => {} });

    expect(service.titled('Toggle', 't.o8')).toBe('Toggle (Ctrl G)');
    expect(service.titled('Other', 't.o9')).toBe('Other');
  });

  it('leaves the mousedown of unbound buttons alone', () => {
    service.register({ id: 't.k', label: 'K', mouseButton: 3, run: () => {} });

    let reachedTarget = false;
    const probe = () => (reachedTarget = true);
    document.body.addEventListener('mousedown', probe);
    const press = new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true });
    document.body.dispatchEvent(press);
    document.body.removeEventListener('mousedown', probe);

    expect(reachedTarget).toBe(true);
    expect(press.defaultPrevented).toBe(false);
  });
});

describe('KeybindingService.fixed (req-484)', () => {
  it('lists the editor keys, and none of their chords can be given to a command', () => {
    const keys = TestBed.inject(KeybindingService);
    const rows = keys.fixed();
    expect(rows.map((r) => r.label)).toContain('Undo');
    expect(rows.find((r) => r.typed === '[[')?.label).toBe('Autocomplete a note name (wikilink)');
    for (const chord of rows.flatMap((r) => r.chords ?? [])) {
      expect(chordProblem(chord), chord).not.toBeNull();
    }
  });
});
