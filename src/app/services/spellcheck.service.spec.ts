import { TestBed } from '@angular/core/testing';
import { DreyApi, SpellCheckResult } from '../../../shared/ipc-api';
import { ToastService } from '../states';
import { SpellcheckService } from './spellcheck.service';

describe('SpellcheckService with a dictionary that cannot be read', () => {
  let answer: SpellCheckResult;
  let asked: number;

  beforeEach(() => {
    asked = 0;
    answer = { language: 'en', misspelled: [], unavailable: true };
    window.dreyApi = {
      checkSpelling: () => {
        asked++;
        return Promise.resolve(answer);
      },
    } as unknown as DreyApi;
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it('says so once, keeps no verdict, and judges the words when it is readable again', async () => {
    const service = TestBed.inject(SpellcheckService);
    const show = vi.spyOn(TestBed.inject(ToastService), 'show');

    expect(await service.check(['helo'], 'en')).toEqual(new Set());
    expect(await service.check(['helo'], 'en')).toEqual(new Set());

    expect(asked).toBe(2);
    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0]).toMatchObject({ kind: 'error', text: expect.stringContaining('en') });

    answer = { language: 'en', misspelled: ['helo'] };
    expect(await service.check(['helo'], 'en')).toEqual(new Set(['helo']));
  });
});
