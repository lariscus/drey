/**
 * req-843: the senior architect profile where code outside the packages reads it (the Assistant's review profile
 * *Architect review*, bundled into its renderer). The text is the prompt library's `SENIOR_ARCHITECT`
 * (`packages/workspace/src/prompts/`); a host swaps it for the owner's layers at its last step (ADR-0131). Pure.
 */
import { SENIOR_ARCHITECT } from '../packages/workspace/src/prompts/senior-architect';

/** The profile, as shipped. */
export const SENIOR_ARCHITECT_PROFILE = SENIOR_ARCHITECT.text;
