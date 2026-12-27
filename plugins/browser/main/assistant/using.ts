/**
 * The Assistant types into a page and presses there (ADR-0189): the owner is asked before the first letter, because many
 * pages send what is typed at once. What he allows is exactly what he saw: has the page, a value or the button changed
 * since, nothing is done; the form is compared once more right before the press. Without a question goes only a search, and only where he allowed that.
 */
import type { PageDid, PageSend, WebTabUse } from '../../../../shared/plugin-api/web-tabs.js';
import { buttonName, isFilled, isSame, isSearch, isStill, planOf, sendOf, type UsePlan } from './form-rule.js';
import type { PageUse } from './page-use.js';
import type { TabPage } from './tab-page.js';

export interface UsingPorts {
  readonly page: Pick<TabPage, 'take' | 'settled' | 'visits' | 'forms' | 'load' | 'contents'> & { readonly use: Pick<PageUse, 'controls' | 'fill' | 'press' | 'quiet' | 'mark'> };
  /** Puts the question to him; false: he said no. */
  ask(send: PageSend): Promise<boolean>;
  /** Throws where the page's site is closed by now. */
  open(): Promise<void>;
  /** Whether it may go out without a question. Absent: only a search may, by `free`. */
  unasked?(plan: UsePlan, site: string): boolean;
  /** Throws once he stopped the work or uses the page himself. */
  going(): void;
}

export const siteOf = (address: string): string => (URL.canParse(address) ? new URL(address).origin : '');

/** `did` grows with each step, so that it says what was done also where the work ends in between. False: he said no. */
export async function useControls(use: WebTabUse, did: PageDid, ports: UsingPorts): Promise<boolean> {
  const { page } = ports;
  await page.take();
  await page.settled();
  await ports.open();
  const plan = planOf(use, await page.use.controls());
  if ('fault' in plan) {
    did.fault = { why: plan.fault, at: plan.control };
    return true;
  }
  const { free } = use;
  const address = page.contents.getURL();
  const unasked = ports.unasked?.(plan, siteOf(address)) ?? (free !== null && !page.forms.wasHeld && isSearch(plan, free, siteOf(address)) && free.take(plan.fill.map(({ value }) => value)));
  if (!unasked) {
    const agreed = await askAbout(plan, use, ports);
    if (agreed === 'no') {
      return false;
    }
    if (agreed === 'changed') {
      did.fault = { why: 'changed' };
      return true;
    }
  }
  ports.going();
  page.forms.hold(unasked);
  try {
    await carryOut(plan, use, did, ports);
  } finally {
    page.forms.hold(false);
  }
  if (unasked && page.forms.wasHeld) {
    did.fault = { why: 'held' };
    await page.load(address); // the browser put a page about an error in its place
  }
  return true;
}

async function askAbout(plan: UsePlan, use: WebTabUse, { page, ask, open }: UsingPorts): Promise<'yes' | 'no' | 'changed'> {
  const { visits } = page;
  const address = page.contents.getURL();
  await page.use.mark(plan.press?.id ?? null);
  try {
    if (!(await ask(sendOf(plan, siteOf(address))))) {
      return 'no';
    }
  } finally {
    await page.use.mark(null);
  }
  await page.take();
  await open();
  const now = planOf(use, await page.use.controls());
  return visits === page.visits && siteOf(address) === siteOf(page.contents.getURL()) && !('fault' in now) && isSame(plan, now) ? 'yes' : 'changed';
}

async function carryOut(plan: UsePlan, use: WebTabUse, did: PageDid, { page: { use: page }, going }: UsingPorts): Promise<void> {
  const { fill, press } = plan;
  for (const { control, value } of fill) {
    const isThere = async (): Promise<boolean> => isStill(control, await page.controls());
    const there = await isThere();
    going();
    const fault = there ? await page.fill(control.id, value, { going, isSame: isThere }) : 'changed';
    if (fault !== null) {
      did.fault = { why: fault, at: control.label };
      return;
    }
    did.filled.push({ label: control.label, value });
  }
  if (press !== null) {
    const isAsDecided = async (): Promise<boolean> => {
      const now = planOf(use, await page.controls());
      return !('fault' in now) && isFilled(plan, now);
    };
    const name = buttonName(press);
    going();
    const fault = await page.press(press.id, { going, isSame: isAsDecided });
    if (fault !== null) {
      did.fault = { why: fault, at: name };
      return;
    }
    did.pressed = name;
  }
  await page.quiet();
}
