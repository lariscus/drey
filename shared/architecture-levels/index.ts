/** How much a change of the code weighs: its facts, each with a level, and the owner's rules over them. Pure. */
export { ARCHITECTURE_FACTS, type ArchitectureFact, type ArchitectureFactId, type ArchitectureRule, type ChangeLevel } from './architecture-fact';
export { architectureFacts, DEFAULT_LEVELS, isFixed, isQuiet, membersText } from './change-levels';
export { higher, levelOf, LEVELS, ruleFor, ruleRefused, stepFrom, underRules, withoutRule, withRule } from './level-rules';
