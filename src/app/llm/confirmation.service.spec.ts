import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ConfirmationService, type ConfirmationRequest } from './confirmation.service';

const change = (title: string): ConfirmationRequest => ({ title, previewStyle: 'localized', before: 'a', after: 'b' });

/** A question that comes while another is open must not answer that one in his place. */
describe('ConfirmationService', () => {
  const service = () => TestBed.inject(ConfirmationService);

  it('keeps the open question, and shows the next one after its answer', async () => {
    const confirm = service();
    const first = confirm.request(change('first'));
    const second = confirm.request(change('second'));
    expect(confirm.pending()?.title).toBe('first');
    confirm.confirm();
    expect(await first).toBe(true);
    expect(confirm.pending()?.title).toBe('second');
    confirm.cancel();
    expect(await second).toBe(false);
    expect(confirm.pending()).toBeNull();
  });

  it('takes back the one nobody waits for, open or waiting', async () => {
    const confirm = service();
    const stop = new AbortController();
    const first = confirm.request(change('first'), stop.signal);
    const second = confirm.request(change('second'));
    stop.abort();
    expect(await first).toBe(false);
    expect(confirm.pending()?.title).toBe('second');
    confirm.confirm();
    expect(await second).toBe(true);
  });
});

it('ConfirmationService says when a question is on the screen, once', () => {
  const confirm = TestBed.inject(ConfirmationService);
  const seen: string[] = [];
  void confirm.request(change('first'), undefined, () => seen.push('first'));
  void confirm.request(change('second'), undefined, () => seen.push('second'));
  expect(seen).toEqual(['first']);
  confirm.confirm();
  expect(seen).toEqual(['first', 'second']);
  confirm.cancel();
});
