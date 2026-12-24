/**
 * Loads the bundled three.js (`three.bundle.mjs`, beside this module in
 * the built plugin) once, on the first model tab — the app's start does not
 * pay for it. The URL is computed, so the build leaves the import alone
 * (a package import would be refused, ADR-0044 rule 1); the page's policy
 * allows scripts from `plugin://`.
 */
import type { ThreeModule } from './three-types';

let pending: Promise<ThreeModule> | null = null;

export function loadThree(): Promise<ThreeModule> {
  if (pending === null) {
    const url = new URL('./three.bundle.mjs', import.meta.url).href;
    pending = (import(/* @vite-ignore */ url) as Promise<ThreeModule>).catch((error: unknown) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}
