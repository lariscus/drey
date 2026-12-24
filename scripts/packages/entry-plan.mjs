/**
 * Turns what consumers import into the entries of the packages. The barrel serves wherever it exports the names, except
 * at run time when it would bring a part of Node that the file itself does without: a window could not load it.
 */
import { isBuiltin } from 'node:module';
import { specifierOf, productOwnerOf } from './layout.mjs';
import { ALWAYS, AUGMENTED, LEAVING, REVIEWED, TESTING } from './reviewed.mjs';

/** All files a file needs, itself included. `kind` is `jsNeeds` or `typeNeeds`. */
export function closure(units, files, kind) {
  const seen = new Set();
  const open = [...files];
  while (open.length > 0) {
    const file = open.pop();
    if (seen.has(file) || !units.has(file)) continue;
    seen.add(file);
    open.push(...units.get(file)[kind]);
  }
  return seen;
}

/** The packages from outside (npm and Node) that `files` name directly. */
export function outsideNeeds(units, files, kind) {
  return new Set([...files].flatMap((file) => [...units.get(file)[kind]].filter((need) => !units.has(need) && !need.includes('.ts'))));
}

function needsNode(units, file) {
  return [...outsideNeeds(units, closure(units, [file], 'jsNeeds'), 'jsNeeds')].some(isBuiltin);
}

/** The file a site gets its names from: a barrel or the file itself. */
function servedBy(site, units, names) {
  const barrel = AUGMENTED.includes(site.to) ? null : names.barrelFor(site.to, site.names);
  if (barrel === null || barrel === site.to || !units.has(barrel)) return site.to;
  return !site.runtime || !needsNode(units, barrel) || needsNode(units, site.to) ? barrel : site.to;
}

const testingPackageOf = (file) => Object.keys(TESTING).find((pkg) => TESTING[pkg].includes(file)) ?? null;
const needsReview = (file) => /^shared\/.+\/|^(?:packages|libs)\//.test(file) && !/^(?:shared\/[\w-]+|packages\/[\w-]+\/src)\/index\.ts$/.test(file) && !/^shared\/plugin-api\/renderer\.ts$/.test(file);

/**
 * `mapped` gives each site its specifier or a reason why it has none; `entries` is repo path -> what it opens;
 * `unreviewed` are the files somebody has to look at before they become entries; `unused` the lines without a consumer.
 */
export function planEntries(sites, units, names, assets) {
  const entries = new Map(ALWAYS.filter((file) => units.has(file)).map((file) => [file, { specifier: specifierOf(file), runtime: true, product: true, sites: 0 }]));
  const unreviewed = new Set();
  const mapped = sites.map((site) => {
    const testing = testingPackageOf(site.to);
    if (testing) return { ...site, specifier: `${testing}/testing` };
    if (assets.has(site.to)) return { ...site, specifier: assets.get(site.to) };
    if (productOwnerOf(site.to) === null || !units.has(site.to)) return { ...site, specifier: null };
    const file = servedBy(site, units, names);
    if (needsReview(file) && !(file in REVIEWED) && !AUGMENTED.includes(file)) unreviewed.add(file);
    const entry = entries.get(file) ?? { specifier: specifierOf(file), runtime: false, product: false, sites: 0 };
    entries.set(file, { ...entry, runtime: entry.runtime || site.runtime, product: entry.product || !site.test, sites: entry.sites + 1 });
    return { ...site, specifier: entry.specifier };
  });
  return { mapped, entries: sorted(entries), unreviewed: [...unreviewed].sort(), unused: Object.keys({ ...REVIEWED, ...LEAVING }).filter((file) => !entries.has(file)) };
}

const sorted = (map) => new Map([...map].sort(([a], [b]) => (a < b ? -1 : 1)));
