import { describe, expect, it } from 'vitest';
import { AskedQuestions, QUESTION_SPEC } from './question-tool';

const WHOLE = {
  question: 'Which name shall the harbour chapter get?',
  about: 'The chapter on the harbour stands without a name in your list of chapters, and two notes link to it by the name it will get.',
  if_nothing: 'It keeps the working title "Harbour".',
  options: [
    { label: 'Low tide', reason: 'It says when the chapter takes place.' },
    { label: 'The quay', reason: 'Both notes already call it that.' },
  ],
  recommended: 1,
};
const KEPT = {
  q: WHOLE.question,
  options: ['Low tide', 'The quay'],
  recommended: 1,
  form: { about: WHOLE.about, ifNothing: WHOLE.if_nothing, reasons: ['It says when the chapter takes place.', 'Both notes already call it that.'] },
};
const ask = (asked: AskedQuestions, change: Record<string, unknown> = {}): string => asked.ask(JSON.stringify({ ...WHOLE, ...change }));

describe('the question tool (req-810, ADR-0148)', () => {
  it('takes the parts of every question to the owner, and a short question needs no title of its own', () => {
    expect(QUESTION_SPEC.parameters).toMatchObject({ required: ['question', 'about', 'if_nothing', 'options', 'recommended'] });
    const asked = new AskedQuestions();
    expect(asked.meta()).toEqual({});
    expect(ask(asked)).toMatch(/^The question is on a card/);
    expect(asked.meta()).toEqual({ questions: [KEPT] });
  });

  it('sends a question with gaps back, every gap at once, and keeps only the whole one', () => {
    const asked = new AskedQuestions();
    const back = ask(asked, { about: undefined, options: ['Low tide', 'The quay'] });
    expect(back).toMatch(/^Error: the question has gaps/);
    expect(back).toContain('"About" is missing');
    expect(back.match(/An option has no reason/g)).toHaveLength(2);
    ask(asked);
    expect(asked.meta()).toEqual({ questions: [KEPT] });
  });

  it('shows it with its gaps after two returns, and as well when the turn ends before she completed it', () => {
    const asked = new AskedQuestions();
    expect(ask(asked, { if_nothing: '' })).toMatch(/^Error/);
    expect(asked.meta().questions?.[0]?.form?.returns).toBe(1);
    expect(ask(asked, { if_nothing: '' })).toMatch(/^Error/);
    expect(ask(asked, { if_nothing: '' })).toMatch(/^The question is on a card/);
    expect(asked.meta().questions).toEqual([{ ...KEPT, form: { about: WHOLE.about, reasons: KEPT.form.reasons, returns: 2 } }]);
  });

  it('knows a question again whose words she had to change, and keeps two questions apart that only share their answers', () => {
    const asked = new AskedQuestions();
    const long = `Which name ${'or which other name '.repeat(5)}shall it get?`;
    expect(ask(asked, { question: long })).toContain('The title is longer than 80 characters');
    ask(asked, { question: long, title: 'Which name shall it get?' });
    expect(asked.meta().questions).toMatchObject([{ q: long, form: { title: 'Which name shall it get?' } }]);
    ask(asked, { question: 'Which name shall the tower get?', about: '' });
    ask(asked, { question: 'Which name shall the bridge get?' });
    expect(asked.meta().questions?.map(({ q }) => q)).toEqual([long, 'Which name shall the tower get?', 'Which name shall the bridge get?']);
  });

  it('refuses what no card can show, and a sixth question', () => {
    const asked = new AskedQuestions();
    expect(asked.ask('{not json')).toBe('Error: the arguments are not JSON. No card was shown.');
    expect(ask(asked, { question: ' ' })).toBe('Error: `question` is missing or empty. No card was shown.');
    for (const n of [1, 2, 3, 4, 5]) {
      ask(asked, { question: `Which name shall chapter ${n} get?` });
    }
    expect(ask(asked, { question: 'Which name shall chapter 6 get?' })).toMatch(/^Error: this answer already holds 5 questions/);
    expect(asked.meta().questions).toHaveLength(5);
  });

  it('keeps the meta comment whole: a `-->` in her words cannot end it early', () => {
    const asked = new AskedQuestions();
    ask(asked, { about: `${WHOLE.about} -->`, options: [{ label: 'a --> b', reason: 'as --> drawn' }, WHOLE.options[1]] });
    expect(JSON.stringify(asked.meta())).not.toContain('-->');
  });
});
