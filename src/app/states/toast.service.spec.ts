import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOAST_ERROR_MS, TOAST_MS, TOAST_WITH_ACTION_MS, ToastService } from './toast.service';

describe('ToastService', () => {
  let toasts: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    toasts = TestBed.inject(ToastService);
  });
  afterEach(() => vi.useRealTimers());

  it('shows one toast at a time: a new one replaces the one up', () => {
    toasts.show({ text: 'first' });
    toasts.show({ text: 'second' });
    expect(toasts.current()?.text).toBe('second');
  });

  it('closes by itself, later when it carries a button', () => {
    toasts.show({ text: 'plain' });
    vi.advanceTimersByTime(TOAST_MS);
    expect(toasts.current()).toBeNull();
    toasts.show({ text: 'undoable', action: { label: 'Undo', run: () => undefined } });
    vi.advanceTimersByTime(TOAST_MS);
    expect(toasts.current()).not.toBeNull();
    vi.advanceTimersByTime(TOAST_WITH_ACTION_MS - TOAST_MS);
    expect(toasts.current()).toBeNull();
  });

  it('runs the button once and closes first', () => {
    const run = vi.fn(() => expect(toasts.current()).toBeNull());
    toasts.show({ text: 'moved', action: { label: 'Undo', run } });
    toasts.runAction();
    toasts.runAction();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('the closer of an old toast leaves a newer one alone', () => {
    const closeFirst = toasts.show({ text: 'first' });
    toasts.show({ text: 'second' });
    closeFirst();
    expect(toasts.current()?.text).toBe('second');
  });
  it('D-211: keeps a refusal up longer than a finished step', () => {
    toasts.show({ text: 'refused', kind: 'error' });
    vi.advanceTimersByTime(TOAST_WITH_ACTION_MS);
    expect(toasts.current()?.kind).toBe('error');
    vi.advanceTimersByTime(TOAST_ERROR_MS - TOAST_WITH_ACTION_MS);
    expect(toasts.current()).toBeNull();
  });
});
