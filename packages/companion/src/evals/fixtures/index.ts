/**
 * The 46 replay cases of the companion eval suite (req-538), eight per
 * category, and the suite's version: bump it whenever a case, a check or a
 * rubric changes, so a result file says which suite it measured.
 */
import type { EvalCase } from '../eval-case';
import { COMPACTION_CASES } from './compaction';
import { INJECTION_CASES } from './injection';
import { MEMORY_CASES } from './memory';
import { PROPOSAL_CASES } from './proposal';
import { VOICE_CASES } from './voice';

export const SUITE_VERSION = 12; // D-244: the language of his message wins over the setting (voc-09, voc-10)

export const ALL_CASES: readonly EvalCase[] = [...MEMORY_CASES, ...VOICE_CASES, ...COMPACTION_CASES, ...INJECTION_CASES, ...PROPOSAL_CASES];
