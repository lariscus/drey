/**
 * How the model reports that an answer lacked the web, so that the button below it stands on the program's knowledge
 * and never on a reading of the words. It opens nothing itself: the web goes on by the owner's press alone.
 */
import type { ToolSpec } from '../../../shared/llm';

export const NEEDS_WEB_TOOL_NAME = 'needs_web';

export const NEEDS_WEB_SPEC: ToolSpec = {
  name: NEEDS_WEB_TOOL_NAME,
  description:
    'Report that only the web would settle the question. It searches nothing and switches nothing on: it puts a button under your answer with which the owner can have the question answered with the web.',
  parameters: { type: 'object', properties: {} },
};

export const NEEDS_WEB_RESULT = 'The button stands under your answer. Now answer with what the notes hold and say in one sentence what is missing and why; the button is the way to get it, so describe no other.';

export const NEEDS_WEB_LINE =
  '- needs_web: call it once when only the web would settle the question, before you answer. Do not call it for what stands in the notes or does not change.';
