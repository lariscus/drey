/**
 * English words as a German voice has to read them to say them right. Only words it says wrong when they are left alone;
 * *Branch*, *Commit*, *Review* or *Dashboard* it knows. No word that is also a German one.
 */

/** Written small; a capital letter and an `s` behind the word are kept. */
export const ENGLISH_WORDS: Readonly<Record<string, string>> = {
  backend: 'bäck-End',
  backlog: 'bäcklock',
  bug: 'bagg',
  build: 'bild',
  bundle: 'bandel',
  button: 'batten',
  cache: 'käsch',
  deployment: 'dieploiment',
  design: 'disein',
  feature: 'fietscher',
  frontend: 'frontent',
  header: 'hedder',
  layout: 'läiaut',
  merge: 'mörtsch',
  merges: 'mörtschis',
  provider: 'proweider',
  queue: 'kjuh',
  release: 'riliehs',
  releases: 'riliehsis',
  run: 'rann',
  runner: 'ranner',
  timeout: 'teimaut',
  toolbar: 'tuhlbar',
  update: 'abdäit',
  worker: 'wörker',
  worktree: 'wörktrie',
};

/** Stems of verbs with German endings: *mergen*, *gemergt*, *deployte*. */
export const ENGLISH_VERBS: Readonly<Record<string, string>> = {
  deploy: 'dieploi',
  merg: 'mörtsch',
  releas: 'riliehs',
  updat: 'abdäit',
};
