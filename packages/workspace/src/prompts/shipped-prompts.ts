import { OWNER_WRITING } from './owner-writing';
import { PLAIN_WRITING } from './plain-writing';
import type { ComposedPrompt, PromptLayerDirs, PromptLibrary } from './prompt-layers';
import { SENIOR_ARCHITECT } from './senior-architect';
import type { ShippedPrompt } from './shipped-prompt';

/** Every overridable default, in the order a host composes them (req-842, req-843; req-973: plain writing). */
export const SHIPPED_PROMPTS: readonly ShippedPrompt[] = [OWNER_WRITING, PLAIN_WRITING, SENIOR_ARCHITECT];

/** The placeholder a prompt file names a default by: `{{<id>}}` (req-843: `{{senior-architect}}`). */
export function shippedPlaceholder(shipped: ShippedPrompt): string {
  return `{{${shipped.id}}}`;
}

/**
 * A prompt text with every default's placeholder replaced by the default's text. `{{owner-writing}}` is not one:
 * the owner rule's placeholder is `{{owner-briefing}}` (req-834), expanded by `shared/owner-briefing.ts`. Pure.
 */
export function expandShippedPrompts(text: string): string {
  let out = text;
  for (const shipped of SHIPPED_PROMPTS.filter((entry) => entry !== OWNER_WRITING)) {
    out = out.replaceAll(shippedPlaceholder(shipped), shipped.text);
  }
  return out;
}

/**
 * req-842, req-843: `text` with each default's bytes swapped for its composition. A composition whose id names
 * no shipped default is ignored; a text without a default is left as it is. Pure.
 */
export function withLayeredPrompts(text: string, composed: readonly ComposedPrompt[]): string {
  let out = text;
  for (const entry of composed) {
    const shipped = SHIPPED_PROMPTS.find((candidate) => candidate.id === entry.id);
    if (shipped !== undefined && entry.text !== shipped.text) {
      out = out.split(shipped.text).join(entry.text);
    }
  }
  return out;
}

/** req-843: every shipped default composed over the same two layer folders, in `SHIPPED_PROMPTS` order. */
export function composeShipped(library: Pick<PromptLibrary, 'compose'>, dirs: PromptLayerDirs): Promise<readonly ComposedPrompt[]> {
  return Promise.all(SHIPPED_PROMPTS.map((shipped) => library.compose(shipped, dirs)));
}
