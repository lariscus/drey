/**
 * `src/app/rail` — the left rail (req-493): the items plugins hang
 * in (`ui.registerRailItem`), in two groups (req-741): the actions at the
 * top, the view switchers above the foot, every workspace between them
 * (ADR-0149), the overflow menu, and at the foot a slot, Help and Settings.
 */
export { Rail } from './rail';
export { RailService, type RailEntry } from './rail.service';
