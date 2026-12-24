/**
 * The notes folder is seen beside whichever project is open (ADR-0149), so the open project cannot be the one that
 * decides about it: a mark one workspace wrote there would open with a switch. In it, and in every folder below it, the
 * strictest answer of all workspaces counts, whichever source a path is read through. Outside it nothing is changed.
 */
import { PIA_ACCESS_INITIAL, piaAccessOf, piaFolderRules, withPiaFolder, withPiaSource, type PiaAccess, type PiaAccessState } from '../../packages/workspace/src/pia-access';
import { closedAround, everyMarkUnder, piaThrough, placesOf, relativeInside, strictestPia, withinAll, type PlacedSource } from '../../packages/workspace/src/pia-places';
import type { AccessWorkspace } from './access';
import { placedSources } from './shut-folders';

/** The key the asked folder has in a view of it. */
const AT = 'at';

/** The source a right is made for, and the workspace whose lists it was made from. */
export interface AskedSource {
  readonly place: PlacedSource | undefined;
  readonly of: AccessWorkspace;
}

const unreadable = (workspace: AccessWorkspace): boolean => workspace.piaUnreadable === true || workspace.denyUnreadable === true;

/** What the lists of `workspace` say about the folder at `names` and every folder below it. */
export function saidAbout(workspace: AccessWorkspace, names: readonly string[]): PiaAccess {
  const pia: PiaAccess = unreadable(workspace) ? { default: 'none' } : (workspace.pia ?? PIA_ACCESS_INITIAL);
  const placed = placedSources(workspace.sources);
  const around = names.map((name) => closedAround(pia, placed, name)).reduce<PiaAccessState>((state, one) => strictestPia(state, one), 'open');
  const below = [
    ...placed.flatMap((source) => withinAll(names, placesOf(source)).map((rel) => ({ rel, state: piaAccessOf(piaThrough(pia, placed, source), source.key, '') }))),
    ...everyMarkUnder(pia, placed, names).filter((mark) => mark.list === 'folders'),
  ].filter(({ rel }) => rel !== '');
  const folders: Record<string, PiaAccessState> = {};
  for (const { rel, state } of below) {
    const key = `${AT}/${rel}`.toLowerCase();
    folders[key] = strictestPia(state, folders[key]);
  }
  return { default: around, folders };
}

/** The folders of other projects in the notes folder: read only while their own project is open. */
function othersInside(workspaces: readonly AccessWorkspace[], notes: PlacedSource, names: readonly string[]): PiaAccess {
  const shown = new Set(workspaces.filter((workspace) => workspace.active || workspace.notes !== undefined).flatMap(({ sources }) => sources.map(({ vaultId }) => vaultId)));
  const others = workspaces.flatMap(({ sources }) => sources.filter(({ vaultId }) => !shown.has(vaultId)));
  const inside = placedSources(others).filter((source) => withinAll(placesOf(notes), placesOf(source)).some((rel) => rel !== ''));
  const rels = inside.flatMap((source) => withinAll(names, placesOf(source))).filter((rel) => rel !== '');
  return { default: 'open', folders: Object.fromEntries(rels.map((rel) => [`${AT}/${rel}`.toLowerCase(), 'none' as const])) };
}

/** The notes folder among the workspaces: the main folder of the one that carries the mark. */
export function notesPlaceOf(workspaces: readonly AccessWorkspace[]): PlacedSource | undefined {
  return workspaces.filter(({ notes }) => notes !== undefined).flatMap(({ sources }) => placedSources(sources.slice(0, 1)))[0];
}

/** `pia` for one source, with the strictest answer of all workspaces wherever the notes folder reaches into it. */
export function strictestInNotes(pia: PiaAccess, { place, of }: AskedSource, workspaces: readonly AccessWorkspace[]): PiaAccess {
  const notes = notesPlaceOf(workspaces);
  if (notes === undefined || place === undefined) {
    return pia;
  }
  const names = placesOf(place);
  const reaches = withinAll(placesOf(notes), names).length > 0 ? [''] : withinAll(names, placesOf(notes));
  if (reaches.length === 0) {
    return pia;
  }
  const views = [...workspaces.map((workspace) => saidAbout(workspace, names)), ...(of.active || of.notes !== undefined ? [othersInside(workspaces, notes, names)] : [])];
  const own = piaFolderRules(pia).filter(({ source }) => source.toLowerCase() === place.key.toLowerCase()).map(({ folder }) => folder);
  const said = views.flatMap(({ folders }) => Object.keys(folders ?? {}).map((key) => key.slice(AT.length + 1)));
  const rels = new Map([...reaches, ...own, ...said].map((rel) => [rel.toLowerCase(), rel]));
  let strict = pia;
  for (const rel of rels.values()) {
    if (reaches.some((reach) => relativeInside(reach, rel) !== null)) {
      const state = views.reduce((worst, view) => strictestPia(worst, piaAccessOf(view, AT, rel)), piaAccessOf(pia, place.key, rel));
      strict = rel === '' ? withPiaSource(strict, place.key, state) : withPiaFolder(strict, place.key, rel, state);
    }
  }
  return strict;
}
