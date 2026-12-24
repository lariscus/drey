import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ToastHost } from './toast-host';
import { ToastService } from './toast.service';

describe('ToastHost (D-211)', () => {
  async function drawn(kind?: 'error'): Promise<HTMLElement> {
    await TestBed.configureTestingModule({ imports: [ToastHost] }).compileComponents();
    const fixture = TestBed.createComponent(ToastHost);
    TestBed.inject(ToastService).show({ text: 'Part 4 waits for "X"', ...(kind === undefined ? {} : { kind }) });
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('draws a finished step with the check, as a status', async () => {
    const host = await drawn();
    expect(host.querySelector('.toast')?.getAttribute('role')).toBe('status');
    expect(host.querySelector('.toast-tick')).not.toBeNull();
    expect(host.querySelector('.toast-alert')).toBeNull();
  });

  it('draws a refusal as an alert, never with the success check', async () => {
    const host = await drawn('error');
    expect(host.querySelector('.toast')?.getAttribute('role')).toBe('alert');
    expect(host.querySelector('.toast-alert')).not.toBeNull();
    expect(host.querySelector('.toast-tick')).toBeNull();
  });
});
