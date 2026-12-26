import type { ScriptedRule } from './scripted-model';

/** Notes a request rewrites, for the specs of *Result* and *Changes*: the text before, the text after, the model that writes it. */

export const OLD_A =
  'Erst mit dem Nachtzug bis Villach, dann mit dem Bus weiter, der Bus hatte zwei Stunden Verspätung und wir standen am Bahnhof ohne Kaffee, also eigentlich ganz am Anfang schon schlechte Laune, dann aber am See alles gut, das Zimmer war klein, der Balkon groß, und am dritten Tag die Wanderung auf den Berg, die viel länger war als gedacht, und danach die Suppe in der Hütte, die beste Suppe überhaupt.';
export const OLD_B =
  'Mit dem Auto, das war die Fahrt, wo unterwegs der Reifen kaputt ging, irgendwo hinter Rostock, und der Mann vom Abschleppdienst hat uns dann das Fischbrötchen empfohlen, das war dann wirklich gut, sonst viel Wind, viel Regen, zwei Tage Sonne, und das Museum mit den Schiffen haben wir nicht geschafft, das müssen wir noch mal machen.';
const NEW_A =
  'Anreise mit Nachtzug und Bus, zwei Stunden Verspätung in Villach. Zimmer klein, aber mit großem Balkon zum See. Höhepunkt: die lange Bergwanderung am dritten Tag und die Suppe in der Hütte.';
const NEW_B = 'Anreise mit dem Auto, Reifenpanne hinter Rostock. Viel Wind und Regen, zwei Sonnentage. Offen geblieben: das Schifffahrtsmuseum.';
const row = (year: string, trip: string, note: string): string => `| ${year} | ${trip} | ${note} |`;
const note = (intro: string, rows: readonly string[], more: readonly string[] = []): string =>
  [
    '# Reisen',
    '',
    `Unsere Reisen ${intro}, damit wir nichts vergessen.`,
    '',
    '| Jahr | Reise | Bemerkung |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '## Ideen',
    '',
    'Als Nächstes vielleicht wieder ans Wasser, aber diesmal mit weniger Gepäck und einer früheren Buchung, weil im Sommer immer alles voll ist.',
    '',
    'Am günstigsten war bisher Rügen im Sommer 2023.',
    '',
    ...more,
  ].join('\n');
export const BEFORE = note('der letzten Jahre', [row('2021', 'Weißensee', OLD_A), row('2022', 'Rügen', OLD_B)]);
export const NOW = note('seit 2021', [
  row('2021', 'Weißensee', NEW_A),
  row('2022', 'Rügen', NEW_B),
  row('2023', 'Lissabon', 'Fünf Tage Stadt, ein Tag am Meer. Die Straßenbahn 28 war überfüllt, zu Fuß war es schöner. Bestes Essen in einer kleinen Taverne in der Alfama.'),
  row('2024', 'Dolomiten', 'Hüttentour über vier Etappen. Zweite Etappe wegen Gewitter abgekürzt, sonst Traumwetter. Nächstes Mal früher buchen.'),
  row('2025', 'Kopenhagen', 'Mit dem Fahrrad durch die Stadt, Ausflug nach Malmö. Teuer, aber die Räder waren im Hotel dabei.'),
]);

/** Everything the approved pictures do not show: columns, removed rows and blocks, headings, lists, code, a quote. */
export const MORE_BEFORE = [
  '# Packliste',
  '',
  'Dieser Absatz steht nicht mehr da.',
  '',
  '| Was | Wo | Menge |',
  '| --- | --- | --- |',
  '| Zelt | Keller | 1 |',
  '| Kocher | Küche | 1 |',
  '| Lampe | Flur | 2 |',
  '',
  '## Vor der Fahrt noch schnell alles erledigen',
  '',
  '- Öl am Auto prüfen',
  '- Reifen aufpumpen lassen, falls sie zu wenig Luft haben',
  '- Karten laden',
  '',
  '> Wer früh fährt, der steht nicht im Stau und hat mehr vom ersten Tag.',
  '',
  '```sh',
  'cp karten/alt.gpx ziel/',
  '```',
  '',
  'Letzter Satz.',
  '',
].join('\n');
export const MORE_NOW = [
  '# Packliste',
  '',
  '| Was | Menge | Gewicht |',
  '| --- | --- | --- |',
  '| Zelt | 1 | 2 kg |',
  '| Lampe | 3 | 200 g |',
  '',
  '## Checkliste',
  '',
  '- Öl am Auto prüfen',
  '- Luftdruck messen',
  '- Karten laden',
  '- Wasser einpacken',
  '',
  '> Morgens um fünf los.',
  '',
  '```sh',
  'cp karten/neu.gpx ziel/',
  '```',
  '',
  'Letzter Satz.',
  '',
  'Ein ganz neuer Absatz.',
  '',
].join('\n');

const line = (at: number): string => `Punkt ${at} steht hier mit ein paar Worten, damit die Notiz länger ist als das Fenster.`;
const points = (texts: readonly string[]): string => ['# Plan', '', ...texts.flatMap((text) => [text, ''])].join('\n');
const lines = Array.from({ length: 60 }, (_, i) => line(i + 1));
const without = (gone: number, changed: readonly number[]): string[] =>
  lines.flatMap((text, i) => (i + 1 === gone ? [] : [changed.includes(i + 1) ? text.replace('ein paar Worten', 'neuen Worten') : text]));

/** A long note: the first request changes two paragraphs, takes one out and adds a blank line, which is no place. */
export const PLAN = points(lines);
export const PLAN_ONCE = points(without(30, [3, 50])).replace(`${line(10)}\n\n`, `${line(10)}\n\n\n`);
const [P20, P20_NEW] = [line(20), line(20).replace('länger ist', 'nicht kürzer ist')];

const cells = (...texts: readonly string[]): string => `| ${texts.join(' | ')} |`;
const release = (intro: string, rows: readonly string[]): string =>
  ['# Versionsplan', '', `Stand der Bereiche ${intro}, damit jeder weiß, woran er ist.`, '', cells('Version', 'Bereich', 'Zuständig', 'Status', 'Geplant', 'Offene Punkte', 'Risiko', 'Nächster Schritt'), cells(...Array<string>(8).fill('---')), ...rows, '', 'Nach der Tabelle.', ''].join('\n');
const EDITOR_ROW = ['2.4 Herbst', 'Editor', 'Anna Berger', 'in Prüfung', '14. Oktober'] as const;
const SEARCH_ROW = ['2.4 Herbst', 'Suche', 'Ben Carter', 'fertig', '20. Oktober', 'keine', 'gering', 'Handbuch'] as const;

/** A table wider than the text: a cell written anew, a short cell, a new row, and a paragraph above it. */
export const RELEASE = release('im September', [
  cells(...EDITOR_ROW, 'Die Reihenfolge der Tasten ist noch nicht klar, und niemand weiß, wer das entscheidet', 'mittel', 'Zweite Prüfung'),
  cells(...SEARCH_ROW),
]);
const RELEASE_NOW = release('im Oktober', [
  cells(...EDITOR_ROW, 'Anna entscheidet bis Freitag über Tastenkürzel', 'gering', 'Zweite Prüfung'),
  cells(...SEARCH_ROW),
  cells('2.5 Winter', 'Tabellen', 'Clara Diaz', 'geplant', '12. Dezember', 'Breite auf kleinen Fenstern', 'gering', 'Entwurf zeigen'),
]);

/** What he asks, and the note the model writes for it. */
export const ASK = { trips: 'Kürze die Bemerkungen.', list: 'Räum die Packliste auf.', plan: 'Überarbeite den Plan.', point: 'Ändere Punkt 20.', release: 'Bring den Versionsplan auf den Stand.' } as const;

const writes = (name: keyof typeof ASK, path: string, old_text: string, new_text: string): ScriptedRule => ({
  name,
  when: { offers: 'vault_edit', user: new RegExp(ASK[name]), test: (request) => request.messages.at(-1)?.role === 'user' },
  reply: { toolCalls: [{ name: 'vault_edit', args: { path, edits: [{ old_text, new_text }] } }] },
});

export const CHANGING_MODEL: ScriptedRule[] = [
  { name: 'title', when: { noTools: true }, reply: { content: 'Notizen' } },
  writes('trips', 'reisen.md', BEFORE.trimEnd(), NOW.trimEnd()),
  writes('list', 'packliste.md', MORE_BEFORE.trimEnd(), MORE_NOW.trimEnd()),
  writes('plan', 'plan.md', PLAN.trimEnd(), PLAN_ONCE.trimEnd()),
  writes('point', 'plan.md', P20, P20_NEW),
  writes('release', 'versionsplan.md', RELEASE.trimEnd(), RELEASE_NOW.trimEnd()),
  { name: 'done', when: { afterTool: 'vault_edit' }, reply: { content: 'Erledigt.' } },
];
