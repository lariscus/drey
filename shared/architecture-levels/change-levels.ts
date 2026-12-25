import type { ComparedTrees, EdgeChange, FilePlace, GoneDeclaration, NewAbility, NewDeclaration, ShapeChange, TreeChange } from '../../packages/code-facts/src';
import type { ArchitectureFact, ArchitectureFactId, ChangeLevel } from './architecture-fact';

/** An interface is shared from so many other parts on that use it. */
const SHARED_BY_PARTS = 3;
/** Inside one part a break is worth a line from so many regions on. */
const LISTED_FROM_REGIONS = 3;
/** So many new classes of one part at once are a large block, whatever the pages say of them. */
const CLUSTER = 4;
/** An edge to a region that so many others already use is no news. */
const HELPER_USED_BY = 8;

/** The level of every kind of fact without a rule of the owner. */
export const DEFAULT_LEVELS: Readonly<Record<ArchitectureFactId, ChangeLevel>> = {
  'new-part': 'stop', 'part-gone': 'stop', 'part-edge': 'stop', 'part-edge-types': 'list', 'region-edge': 'list', 'helper-edge': 'silent', 'new-region': 'list',
  'broken-shared-interface': 'stop', 'broken-interface': 'list', 'grown-interface': 'list', 'interface-between-parts': 'stop', 'new-interface': 'list', 'new-data': 'list',
  'named-component': 'stop', 'component-cluster': 'stop', 'new-component': 'list', 'shared-component-gone': 'stop', 'component-gone': 'list',
  'new-network': 'stop', 'new-program': 'stop', 'watches-folders': 'stop', 'ability-again': 'list', 'first-write': 'list',
  'format-gone': 'stop', 'format-place': 'stop', 'format-key': 'list', 'new-package': 'stop', 'new-dev-package': 'list', 'package-gone': 'list',
  'guard-shape': 'stop', 'guard-inside': 'list', 'new-decision': 'stop', 'decision-only': 'list', 'decision-text': 'list', 'fixed-rule': 'stop', 'lint-rule': 'list',
};

/** What no rule can put below a stop. */
const FIXED: ReadonlySet<ArchitectureFactId> = new Set(['new-network', 'guard-shape', 'format-gone', 'new-decision', 'fixed-rule']);
export const isFixed = (fact: ArchitectureFactId): boolean => FIXED.has(fact);

const NOTHING: TreeChange = {
  newParts: [], goneParts: [], newRegions: [], partEdges: [], regionEdges: [], shapes: [], added: [], gone: [], abilities: [], packages: [], packagesGone: [], formats: [],
  decisions: [], invariants: false, cycles: 0, ruleFiles: [], partsFile: false, levelsFile: null, files: [], unread: { imports: [], known: [], files: [], names: [] },
};

type Place = Pick<ArchitectureFact, 'part' | 'region'>;

const fact = (id: ArchitectureFactId, place: Place, name: string, detail = ''): ArchitectureFact => ({ fact: id, part: place.part, region: place.region, name, detail, level: DEFAULT_LEVELS[id] });
/** One that was seen in a single file. */
const inFile = (id: ArchitectureFactId, place: Place, name: string, file: string): ArchitectureFact => ({ ...fact(id, place, name, file), file });
const lastOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
/** A document or a manifest stands for itself: a rule for it names its folder. */
const documentPlace = (file: string): Place => ({ part: file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : file, region: file });

/**
 * The facts of a change, each with its default level. Silent ones are among them: a rule can raise them. `named` holds
 * the components the architecture pages name (`namedComponents`), before the change or after it. Alone, a new class
 * counts as a component only if it is there; so does one that goes, unless several parts used it.
 */
export function architectureFacts({ change, places }: ComparedTrees, named: ReadonlySet<string> = new Set()): ArchitectureFact[] {
  const at = (file: string): FilePlace => (Object.hasOwn(places, file) ? places[file] : undefined) ?? documentPlace(file);
  const whole = (part: string): Place => ({ part, region: part });
  return [
    ...change.newParts.map((part) => fact('new-part', whole(part), part)),
    ...change.goneParts.map((part) => fact('part-gone', whole(part), part)),
    ...change.partEdges.map((edge) => edgeFact(edge, edge.runtime ? 'part-edge' : 'part-edge-types')),
    ...change.regionEdges.filter((edge) => edge.runtime).map((edge) => edgeFact(edge, edge.others >= HELPER_USED_BY ? 'helper-edge' : 'region-edge')),
    ...change.newRegions.filter(({ part }) => !change.newParts.includes(part)).map((region) => fact('new-region', region, region.region)),
    ...change.shapes.flatMap((shape) => shapeFacts(shape, at(shape.file))),
    ...clusterFacts(change.added, at),
    ...change.added.flatMap((one) => addedFacts(one, at(one.file), named)),
    ...change.gone.flatMap((gone) => goneFacts(gone, at(gone.file), named)),
    ...guardsInside(change.files, change.shapes, at),
    ...change.abilities.flatMap((ability) => abilityFacts(ability, at(ability.file))),
    ...documentFacts(change),
  ];
}

/** Something changed that is too small to be a fact: that nothing changed would be wrong to say. */
export function isQuiet({ change, places }: ComparedTrees): boolean {
  const facts = (part: Partial<TreeChange>): number => architectureFacts({ change: { ...NOTHING, ...part }, places }).length;
  return (
    change.partsFollow === true ||
    change.shapes.some((shape) => facts({ shapes: [shape] }) === 0) ||
    change.added.some((one) => facts({ added: [one] }) === 0) ||
    change.gone.some((one) => facts({ gone: [one] }) === 0) ||
    change.regionEdges.some((edge) => !edge.runtime) ||
    change.abilities.some((ability) => facts({ abilities: [ability] }) === 0)
  );
}

const edgeFact = (edge: EdgeChange, id: ArchitectureFactId): ArchitectureFact => ({
  ...fact(id, { part: edge.part, region: edge.from }, `${edge.from} > ${edge.to}`, edge.at),
  ...(edge.uses === undefined ? {} : { uses: edge.uses }),
});

/** A constant has a value, no shape others call. */
const isGuardShape = (shape: ShapeChange, place: FilePlace): boolean => place.guard === true && shape.kind !== 'const';

function shapeFacts(shape: ShapeChange, place: FilePlace): ArchitectureFact[] {
  if (place.guard === true) {
    return isGuardShape(shape, place) ? [inFile('guard-shape', place, shape.name, shape.file)] : [];
  }
  const own = memberFacts(shape, place);
  if (shape.opened !== true || shape.parts.length === 0) {
    return own;
  }
  // It was the form of what goes in or comes out, and is an interface two parts agree on from now on.
  const members = membersText(shape.name, membersOf(shape));
  return [{ ...inFile('interface-between-parts', place, shape.name, shape.file), ...(members === '' ? {} : { detail: members }), count: shape.parts.length }, ...own.filter((one) => one.fact !== 'grown-interface')];
}

const membersOf = ({ added, removed, changed }: ShapeChange): readonly string[] => [...added, ...removed, ...changed.map(({ name }) => name)];

function memberFacts(shape: ShapeChange, place: FilePlace): ArchitectureFact[] {
  const broken = [...shape.removed, ...shape.changed.filter((member) => !member.compatible).map((member) => member.name)];
  if (broken.length === 0) {
    const grown = [...shape.added, ...shape.changed.map((member) => member.name)];
    return shape.parts.length === 0 ? [] : [{ ...inFile('grown-interface', place, shape.name, shape.file), detail: membersText(shape.name, grown), count: shape.parts.length }];
  }
  if (shape.parts.length === 0 && shape.regions.length < LISTED_FROM_REGIONS) {
    return [];
  }
  return [{ ...inFile(isShared(shape.parts, place) ? 'broken-shared-interface' : 'broken-interface', place, shape.name, shape.file), detail: membersText(shape.name, broken), count: shape.parts.length }];
}

/** A function or an alias has no member with a name of its own. */
export const membersText = (name: string, members: readonly string[]): string => members.map((member) => (member === '()' || member === '=' ? name : member)).slice(0, 4).join(', ');

const isGuardName = ({ kind }: NewDeclaration, place: FilePlace): boolean => place.guard === true && (kind === 'class' || kind === 'function' || kind === 'enum');
/** An error is a kind of message, no component. */
const isComponent = ({ kind, name }: NewDeclaration, place: FilePlace): boolean => place.guard !== true && kind === 'class' && !name.endsWith('Error');
/** From so many other parts on an interface is shared; one that code of others builds on already is with one. */
const isShared = (parts: readonly string[], place: FilePlace): boolean => parts.length >= (place.sdk === true ? 1 : SHARED_BY_PARTS);

function clusterFacts(added: readonly NewDeclaration[], at: (file: string) => FilePlace): ArchitectureFact[] {
  const byPart = new Map<string, string[]>();
  added.filter((one) => isComponent(one, at(one.file))).forEach(({ file, name }) => byPart.set(at(file).part, [...(byPart.get(at(file).part) ?? []), name]));
  return [...byPart].filter(([, names]) => names.length >= CLUSTER).map(([part, names]) => ({ ...fact('component-cluster', { part, region: part }, names.join(', ')), count: names.length }));
}

function goneFacts(gone: GoneDeclaration, place: FilePlace, named: ReadonlySet<string>): ArchitectureFact[] {
  const { file, name, kind, parts } = gone;
  if (isGuardName(gone, place)) {
    return [inFile('guard-shape', place, name, file)];
  }
  if (isShared(parts, place) || (kind === 'class' && named.has(name))) {
    return [{ ...inFile('shared-component-gone', place, name, file), count: parts.length }];
  }
  return kind === 'class' || parts.length > 0 ? [inFile('component-gone', place, name, file)] : [];
}

function addedFacts(one: NewDeclaration, place: FilePlace, named: ReadonlySet<string>): ArchitectureFact[] {
  const { file, name, kind, parts = [] } = one;
  if (isGuardName(one, place)) {
    return [inFile('guard-shape', place, name, file)];
  }
  // A function that others call is no interface two parts agree on, and neither is the form of what goes in or comes out.
  if ((kind === 'interface' || kind === 'type' || kind === 'function') && parts.length > 0) {
    return [{ ...inFile(kind === 'function' ? 'new-interface' : one.isData === true ? 'new-data' : 'interface-between-parts', place, name, file), count: parts.length }];
  }
  return !isComponent(one, place) ? [] : [inFile(named.has(name) ? 'named-component' : 'new-component', place, name, file)];
}

function guardsInside(files: readonly string[], shapes: readonly ShapeChange[], at: (file: string) => FilePlace): ArchitectureFact[] {
  const shaped = new Set(shapes.filter((shape) => isGuardShape(shape, at(shape.file))).map(({ file }) => file));
  return files.filter((file) => at(file).guard === true && !shaped.has(file)).map((file) => inFile('guard-inside', at(file), lastOf(file), file));
}

function abilityFacts({ file, ability, first }: NewAbility, place: Place): ArchitectureFact[] {
  switch (ability) {
    case 'watch':
      return [inFile('watches-folders', place, lastOf(file), file)];
    case 'write':
      return first ? [inFile('first-write', place, place.region, file)] : [];
    case 'process':
    case 'browser':
      return [{ ...inFile(first ? 'new-program' : 'ability-again', place, place.region, file), detail: `${ability}: ${file}` }];
    default:
      return [{ ...inFile(first ? 'new-network' : 'ability-again', place, place.region, file), detail: `${ability}: ${file}` }];
  }
}

function documentFacts(change: TreeChange): ArchitectureFact[] {
  const decisionId = { new: 'new-decision', status: 'new-decision', text: 'decision-text' } as const;
  const onPaper = change.files.length === 0;
  return [
    ...change.packages.map((one) => fact(one.dev ? 'new-dev-package' : 'new-package', documentPlace(one.in), one.name, `${one.version}, ${one.in}`)),
    ...change.packagesGone.map((one) => fact('package-gone', documentPlace(one.in), one.name, `${one.version}, ${one.in}`)),
    ...change.formats.flatMap((format) => [
      ...listed('format-gone', format.file, format.keysGone),
      ...listed('format-place', format.file, format.placesNew),
      ...listed('format-key', format.file, format.keysNew),
    ]),
    ...change.decisions.map(({ file, what, before, after }) => ({
      ...inFile(onPaper && what !== 'text' ? 'decision-only' : decisionId[what], documentPlace(file), lastOf(file).replace(/\.md$/, ''), file),
      detail: what === 'status' ? `${before} > ${after}` : '',
    })),
    ...(change.invariants ? [fact('fixed-rule', documentPlace('CLAUDE.md'), 'invariants')] : []),
    ...(change.cycles > 0 ? [fact('fixed-rule', documentPlace('scripts/cycles-baseline.json'), 'import cycles', `+${change.cycles}`)] : []),
    ...(change.partsFile && change.partsFollow !== true ? [fact('fixed-rule', documentPlace('docs/architecture/parts-of-code.yaml'), 'parts-of-code.yaml')] : []),
    ...(change.levelsFile === null ? [] : [fact('fixed-rule', documentPlace(change.levelsFile), lastOf(change.levelsFile))]),
    ...change.ruleFiles.map((file) => inFile('lint-rule', documentPlace(file), lastOf(file), file)),
  ];
}

const listed = (id: ArchitectureFactId, file: string, names: readonly string[]): ArchitectureFact[] => names.map((name) => inFile(id, documentPlace(file), name, file));
