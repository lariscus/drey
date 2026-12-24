// @vitest-environment jsdom
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import type { CodeColours } from '../../../shared/app-config';
import { SettingsService } from './settings.service';
import { ThemeService } from './theme.service';

describe('ThemeService writes the look onto <html> (req-976)', () => {
  const codeColours = signal<CodeColours>('vivid');

  function start(): ThemeService {
    const settings = {
      appearanceTheme: signal('washi'),
      editorReadableLine: signal(true),
      editorTextSize: signal(16),
      appearanceCodeColours: codeColours,
    };
    TestBed.configureTestingModule({ providers: [{ provide: SettingsService, useValue: settings }] });
    return TestBed.inject(ThemeService);
  }

  afterEach(() => {
    codeColours.set('vivid');
    TestBed.resetTestingModule();
    delete document.documentElement.dataset['codeColours'];
  });

  it('names the code colours beside the theme, and follows a change', () => {
    start();
    TestBed.tick();
    const root = document.documentElement;
    expect(root.dataset['theme']).toBe('light');
    expect(root.dataset['palette']).toBe('washi');
    expect(root.dataset['codeColours']).toBe('vivid');
    codeColours.set('muted');
    TestBed.tick();
    expect(root.dataset['codeColours']).toBe('muted');
  });
});
