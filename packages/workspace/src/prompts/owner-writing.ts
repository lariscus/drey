import type { ShippedPrompt } from './shipped-prompt';

/**
 * The one rule for every text the crew, Pia and the Assistant address to the owner (req-834, req-835,
 * `owner-writing.md` of the layers, req-842): the owner's shape of 2026-12-11, „so groß wie nötig". The shipped
 * default the personal and the workspace layer compose over. No em dashes: Pia's mission forbids them in what she
 * writes, and the rule must not teach the opposite. Raise the version with every change of the text.
 */
const TEXT =
  'Writing for the owner. The owner is an architect who runs many projects and remembers little of this one; he ' +
  'reads what you write hours later, between other work. Write the way a tech lead briefs him: 1. Context ' +
  'first: which project, which part, what it is for. 2. The point in plain words; explain every term of this ' +
  'project, the concept or the code at first use, so that he has to look nothing up. ' +
  '3. Why it matters: what waits on it, what breaks or stays undecided. 4. When he must decide: two or ' +
  'three options, each with what it means for him, and your recommendation with its reason. 5. What happens next, ' +
  'or exactly what he has to do. Write as much as he needs to decide or act without asking back, and leave out ' +
  'the rest. The language is the one the language rule of ' +
  'this prompt sets; without one, that of his own words (his message, else the order, concept or note). ' +
  'Terms the concept defines stay as written, explained once; headings, field names, markers and commands stay exactly as the brief spells them. ' +
  'Where a field must stay short (a title, a log line, a verdict), keep it short and put the explanation in the ' +
  'field meant for it.';

export const OWNER_WRITING: ShippedPrompt = { id: 'owner-writing', version: 4, text: TEXT }; // D-244: the language is left to the prompt's one language rule
