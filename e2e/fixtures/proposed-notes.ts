import { NOW as TRIPS } from './changed-notes';
import { lastOf, type ModelRequest, type ScriptedRule } from './scripted-model';

export { TRIPS };

/** Notes a review proposes on, for the specs of the proposals: the texts, and the model that leaves them. */

export const TRIP = 'Nächstes Mal früher buchen.';
export const TRIP_NEW = 'Hütten für die nächste Tour bis Ende Februar buchen.';
export const IDEA =
  'Als Nächstes vielleicht wieder ans Wasser, aber diesmal mit weniger Gepäck und einer früheren Buchung, weil im Sommer immer alles voll ist.';
export const IDEA_NEW = 'Nächste Reise: wieder ans Wasser. Bis März buchen, im Sommer ist alles voll. Nur Handgepäck.';
export const CHEAP = 'Am günstigsten war bisher Rügen im Sommer 2023.';
export const CHEAP_NEW = 'Am günstigsten war bisher Rügen im Sommer 2022.';

/** A section somebody asked for once, and the note it goes into. */
export const PLAN_2027 = ['# 2027', '', 'Eine Reise mit wenig Menschen.', '', '## Offen', '', '- Fähre buchen', '- Hütte suchen', ''].join('\n');
export const RULES = ['## Vorgaben für die Planung (Details)', '', '- Sechs Tage an einem Ort', '- Vegetarische Küche', ''].join('\n');

export const ASKED = { review: 'Mach ein Review der Notiz.', rules: 'Ergänze die Vorgaben als Abschnitt.', ferry: 'Schreib bei der Fähre das Datum dazu.' } as const;

const propose = (old_text: string, new_text: string, why: string): { name: string; args: Record<string, unknown> } => ({
  name: 'vault_propose',
  args: { path: 'reisen.md', edits: [{ old_text, new_text }], why },
});
const fresh = (request: ModelRequest): boolean => request.messages.at(-1)?.role === 'user';
const edits = (...pairs: readonly (readonly [string, string])[]) => ({
  toolCalls: [{ name: 'vault_edit', args: { path: 'plan.md', edits: pairs.map(([old_text, new_text]) => ({ old_text, new_text })) } }],
});
const ADDS = ['## Offen', `${RULES}\n## Offen`] as const;
const DATES = ['- Fähre buchen', '- Fähre buchen bis 2. Februar'] as const;

export const PROPOSING_MODEL: ScriptedRule[] = [
  { name: 'title', when: { noTools: true }, reply: { content: 'Notizen' } },
  {
    name: 'review',
    when: { offers: 'vault_propose', user: new RegExp(ASKED.review), test: fresh },
    reply: {
      toolCalls: [
        propose(TRIP, TRIP_NEW, 'Mit einem Datum wird aus dem Vorsatz eine Aufgabe.'),
        propose(IDEA, IDEA_NEW, 'Drei Vorsätze steckten in einem Satz; einzeln sind sie leichter zu finden.'),
        {
          name: 'vault_comment_add',
          args: {
            path: 'reisen.md',
            quote: CHEAP,
            text: 'In der Tabelle steht Rügen im Jahr 2022, hier 2023. Welches Jahr stimmt?',
            wordings: [
              { label: 'Im Satz', old_text: CHEAP, new_text: CHEAP_NEW },
              { label: 'In der Tabelle', old_text: '2022 | Rügen', new_text: '2023 | Rügen' },
            ],
          },
        },
      ],
    },
  },
  { name: 'rules', when: { offers: 'vault_edit', user: new RegExp(ASKED.rules), test: fresh }, reply: edits(ADDS) },
  {
    // Somebody who misses the section in what it was given writes it again.
    name: 'ferry',
    when: { offers: 'vault_edit', user: new RegExp(ASKED.ferry), test: fresh },
    reply: (request) => (lastOf(request, 'user').includes(RULES.trim()) ? edits(DATES) : edits(ADDS, DATES)),
  },
  {
    name: 'reviewed',
    when: { afterTool: 'vault_comment_add' },
    reply: { content: 'Zwei Vorschläge und eine Frage stehen in der Notiz. Die Frage betrifft das Jahr der Rügen-Reise: Tabelle und Text sagen Verschiedenes.' },
  },
  { name: 'done', when: { afterTool: 'vault_edit' }, reply: { content: 'Erledigt.' } },
];
