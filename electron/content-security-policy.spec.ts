import { describe, expect, it } from 'vitest';
import { buildCapturePagePolicy, buildContentSecurityPolicy, buildPluginPagePolicy, isAppDocument } from './content-security-policy';

function directive(policy: string, name: string): string[] {
  const found = policy.split('; ').find((part) => part.startsWith(`${name} `));
  return found === undefined ? [] : found.split(' ').slice(1);
}

describe('buildContentSecurityPolicy', () => {
  it('allows scripts only from the app bundle and plugin directories', () => {
    const policy = buildContentSecurityPolicy();
    expect(directive(policy, 'script-src')).toEqual(["'self'", 'plugin:']);
    expect(policy).not.toContain('unsafe-eval');
  });

  it('denies everything that has no directive of its own', () => {
    const policy = buildContentSecurityPolicy();
    expect(directive(policy, 'default-src')).toEqual(["'none'"]);
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
    expect(directive(policy, 'form-action')).toEqual(["'none'"]);
  });

  it('allows inline styles but never inline scripts', () => {
    const policy = buildContentSecurityPolicy();
    expect(directive(policy, 'style-src')).toContain("'unsafe-inline'");
    expect(directive(policy, 'script-src')).not.toContain("'unsafe-inline'");
  });

  it('frames only vault files, plugin pages and the page that draws diagrams', () => {
    expect(directive(buildContentSecurityPolicy(), 'frame-src')).toEqual(['plugin:', 'drey-asset:', 'app://app/diagram-frame.html']);
    expect(directive(buildContentSecurityPolicy('http://localhost:4200/'), 'frame-src')).toContain('http://localhost:4200/diagram-frame.html');
  });

  it('connects to local schemes only outside a dev run', () => {
    expect(directive(buildContentSecurityPolicy(), 'connect-src')).toEqual([
      "'self'",
      'plugin:',
      'drey-asset:',
    ]);
  });

  it('adds the dev server socket in a dev run and nothing else', () => {
    const policy = buildContentSecurityPolicy('http://localhost:4200');
    expect(directive(policy, 'connect-src')).toEqual([
      "'self'",
      'plugin:',
      'drey-asset:',
      'ws://localhost:4200',
    ]);
    expect(directive(policy, 'script-src')).toEqual(["'self'", 'plugin:']);
  });
});

describe('buildPluginPagePolicy', () => {
  it('names no address outside the plugin, for no kind of load', () => {
    const allowed = buildPluginPagePolicy().split('; ').flatMap((part) => part.split(' ').slice(1));
    expect(new Set(allowed)).toEqual(new Set(["'none'", "'self'", "'wasm-unsafe-eval'", "'unsafe-inline'", 'data:', 'blob:']));
  });

  it('runs scripts from files only and denies what it does not name', () => {
    expect(directive(buildPluginPagePolicy(), 'script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(directive(buildPluginPagePolicy(), 'default-src')).toEqual(["'none'"]);
    expect(directive(buildPluginPagePolicy(), 'form-action')).toEqual(["'none'"]);
  });
});

describe('buildCapturePagePolicy', () => {
  it('gives the slip its own script and stylesheet and a picture as data, and no connection', () => {
    expect(buildCapturePagePolicy()).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
  });
});

describe('isAppDocument', () => {
  it('matches the page and leaves out the splash and other files', () => {
    expect(isAppDocument('/')).toBe(true);
    expect(isAppDocument('/index.html')).toBe(true);
    expect(isAppDocument('/splash.html')).toBe(false);
    expect(isAppDocument('/main-ABCDEFGH.js')).toBe(false);
    expect(isAppDocument('/assets/licenses.json')).toBe(false);
  });
});
