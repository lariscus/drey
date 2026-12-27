/**
 * The lock file of a new plugin, cut out of Drey's own: the packages its `package.json` names and all they need, where
 * Drey's lock file has them. So `npm ci` installs what the kit was built and tested with, each package held against its
 * checksum, and making a kit asks no registry.
 */

/** The place Node finds `name` in, seen from the package at `from`; null when the lock file has none. */
function placeOf(packages, name, from) {
  for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf('/node_modules/')))) {
    const place = `${at === '' ? '' : `${at}/`}node_modules/${name}`;
    if (place in packages) return place;
    if (at === '') return null;
  }
}

/** What the package at a place needs: name and whether it can do without. An optional peer comes only when something else brings it. */
function needsOf({ dependencies = {}, optionalDependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} }) {
  const must = Object.keys(dependencies).filter((name) => !(name in optionalDependencies));
  const peers = Object.keys(peerDependencies).filter((name) => peerDependenciesMeta[name]?.optional !== true);
  return [...[...must, ...peers].map((name) => ({ name, optional: false })), ...Object.keys(optionalDependencies).map((name) => ({ name, optional: true }))];
}

/** Every place reached from `names`, with whether only optional packages lead there. */
function reached(packages, names) {
  const optionalAt = new Map();
  const open = names.map((name) => ({ name, from: '', optional: false }));
  while (open.length > 0) {
    const { name, from, optional } = open.pop();
    const place = placeOf(packages, name, from);
    if (place === null) {
      if (optional) continue;
      throw new Error(`Drey's package-lock.json has no ${name}, which ${from || 'a new plugin'} needs`);
    }
    if (optionalAt.has(place) && (optionalAt.get(place) === false || optional)) continue;
    optionalAt.set(place, optional);
    for (const need of needsOf(packages[place])) open.push({ ...need, from: place, optional: need.optional || optional });
  }
  return optionalAt;
}

/** The lock file for `manifest`, whose `devDependencies` name exact versions. */
export function lockFor(manifest, { lockfileVersion, packages }) {
  const { name, version, devDependencies } = manifest;
  const places = reached(packages, Object.keys(devDependencies));
  const wrong = Object.entries(devDependencies).find(([one, wanted]) => packages[`node_modules/${one}`].version !== wanted);
  if (wrong !== undefined) throw new Error(`${wrong[0]} is installed in ${wrong[1]}, and Drey's package-lock.json names ${packages[`node_modules/${wrong[0]}`].version}: run npm ci`);
  const entries = [...places.keys()].sort().map((place) => {
    const { dev, devOptional, optional, peer, ...entry } = packages[place];
    return [place, { ...entry, dev: true, ...(places.get(place) ? { optional: true } : {}) }];
  });
  return { name, version, lockfileVersion, requires: true, packages: { '': { name, version, devDependencies }, ...Object.fromEntries(entries) } };
}
