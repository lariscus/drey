import { markdownTree } from '../markdown/tree';
import { errandsIn, type FoundErrand } from './find';
import { atPlace, type ErrandPlace } from './place';

/** The errands of a note in their order, by the editor's grammar. */
export const findErrands = (text: string, names: readonly string[]): readonly FoundErrand[] => errandsIn(text, names, markdownTree);

/** The errand of a place in the note as it reads now; null once its line changed or it is not clear any more which it is. */
export const errandAt = (text: string, names: readonly string[], place: ErrandPlace): FoundErrand | null => atPlace(findErrands(text, names), place);
