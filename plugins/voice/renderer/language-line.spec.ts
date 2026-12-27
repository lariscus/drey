import { describe, expect, it } from 'vitest';
import { translate } from '../../../test-support/plugin-catalogs';
import { installedLanguage, missingLanguage, voiceSetup } from '../../../test-support/voice-setup';
import type { LanguageSetup, VoiceSetup } from '../shared/voice-setup';
import { languageLine } from './language-line';

const i18n = { t: translate } as unknown as Parameters<typeof languageLine>[0];
const line = (de: LanguageSetup, over: Partial<VoiceSetup> = {}, en: LanguageSetup = missingLanguage()) => languageLine(i18n, voiceSetup({ de, en }, over), 'de');
const stopped = (over: Partial<LanguageSetup> = {}): LanguageSetup => missingLanguage({ state: 'stopped', have: 104_000_000, ...over });

describe('the row of a language', () => {
  it.each<[string, string[], ReturnType<typeof line>]>([
    ['235 MB to download: program 8 MB from github.com, voice 227 MB from huggingface.co', ['install'], line(missingLanguage())],
    ['227 MB to download: voice from huggingface.co', ['install'], line(missingLanguage({ program: 0, total: 226_895_570 }))],
    ['Your own files read every answer. 235 MB to download, from github.com and huggingface.co', ['install'], line(missingLanguage(), { own: 'all' })],
    ['Your own files read German answers. 227 MB to download, from huggingface.co', ['install'], line(missingLanguage({ program: 0, total: 226_895_570 }), { own: 'de' })],
    ['Downloading · 104 of 235 MB · 44 %', ['cancel'], line(stopped({ state: 'loading' }))],
    ['Stopped · 104 of 235 MB are kept', ['discard', 'continue'], line(stopped())],
    ['Installed · takes 227 MB, plus 22 MB for the program both use', ['remove'], line(installedLanguage())],
    ['huggingface.co cannot be reached. 104 of 235 MB are kept.', ['discard', 'again'], line(stopped({ fault: { kind: 'unreachable', host: 'huggingface.co' } }))],
    ['github.com cannot be reached.', ['again'], line(stopped({ have: 0, fault: { kind: 'unreachable', host: 'github.com' } }))],
    ['The model is not the file Drey expects and was deleted. Nothing was started.', ['discard', 'again'], line(stopped({ fault: { kind: 'wrong', file: 'model' } }))],
    ['Drive C has 90 MB free, 260 MB are needed.', ['again'], line(stopped({ have: 0, fault: { kind: 'space', drive: 'C', free: 90_400_000, needed: 259_890_000 } }))],
    ['huggingface.co does not give Drey the listed file. A newer Drey or your own files can help.', ['discard', 'again'], line(stopped({ fault: { kind: 'refused', host: 'huggingface.co' } }))],
    ['The speech program is no longer the file Drey installed and was not started. Try again downloads 8 MB from github.com.', ['remove', 'again'], line(installedLanguage({ fault: { kind: 'exchanged' }, program: 7_914_990, voice: null }))],
    ['The speech program is missing. Try again downloads 8 MB from github.com.', ['remove', 'again'], line(installedLanguage({ fault: { kind: 'missing' }, program: 7_914_990, voice: null }))],
    ['The files are right, but the program could not be started.', ['remove', 'again'], line(installedLanguage({ fault: { kind: 'blocked' }, voice: null }))],
  ])('says "%s"', (text, acts, seen) => {
    expect([seen.text, seen.acts]).toEqual([text, acts]);
  });

  it('shows how far it is, and whether it moves', () => {
    expect([line(stopped({ state: 'loading' })).bar, line(stopped()).bar, line(missingLanguage()).bar, line(installedLanguage()).bar]).toEqual([{ percent: 44, stands: false }, { percent: 44, stands: true }, null, null]);
  });

  it('says why nothing can be loaded now', () => {
    expect(line(missingLanguage()).blocked).toBeNull();
    expect(line(missingLanguage(), {}, missingLanguage({ state: 'loading' })).blocked).toBe('Wait until English is downloaded.');
    expect(line(missingLanguage(), { installable: false }).blocked).toBe('Not available on this system yet');
  });
});
