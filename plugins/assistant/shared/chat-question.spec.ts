import { describe, expect, it } from 'vitest';
import { parseAskPayload } from './ask';
import { parseChatNote, serializeTurn, type ChatNoteTurn } from './chat-note';
import { answerMessage, answerText, draftOfQuestion, parseAnswers, parseQuestions, questionsBlock } from './chat-question';

const PLATFORM = { q: 'Platform — macOS, Linux, or both?', options: ['macOS', 'Linux', 'Both'], recommended: 2 };
const KEEPER = { q: 'Who is the keeper?', options: ['The family as a whole', 'Individual squirrels'] };

const noteOf = (turns: readonly ChatNoteTurn[]): string =>
  ['---', 'kind: chat', '---', '', ...turns.flatMap((turn) => [serializeTurn(turn), ''])].join('\n');

const askTurn = (text: string, meta: ChatNoteTurn['meta'] = {}): ChatNoteTurn => ({ role: 'user', at: null, meta, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });
const piaTurn = (text: string, meta: ChatNoteTurn['meta'] = {}): ChatNoteTurn => ({ role: 'assistant', at: null, meta, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

describe('the questions of her turn and the answers of his, as the note holds them (req-810)', () => {
  it('reads a list of questions, the answer she recommends as its index', () => {
    expect(parseQuestions([PLATFORM, KEEPER])).toEqual([PLATFORM, KEEPER]);
    expect(parseQuestions(undefined)).toBeUndefined();
    expect(parseQuestions([])).toBeUndefined();
  });

  it('reads nothing from a mangled list: a question without text, one answer only, a recommendation outside the answers', () => {
    expect(parseQuestions([{ q: '', options: ['a', 'b'] }])).toBeUndefined();
    expect(parseQuestions([{ q: 'One?', options: ['only one'] }])).toBeUndefined();
    expect(parseQuestions([{ q: 'Six?', options: ['1', '2', '3', '4', '5', '6'] }])).toBeUndefined();
    expect(parseQuestions([{ q: 'Which?', options: ['a', 'b'], recommended: 2 }])).toBeUndefined();
    expect(parseQuestions([{ q: 'Which?', options: ['a', 7] }])).toBeUndefined();
    expect(parseQuestions('yes')).toBeUndefined();
  });

  it('reads the form around a question, one with gaps too; a question of an older chat has none and still reads', () => {
    const whole = { ...KEEPER, recommended: 1, form: { about: 'Who looks after the store.', ifNothing: 'Nobody does.', reasons: ['Fair.', ''] } };
    const gaps = { q: 'And now?', options: [], form: { reasons: [], returns: 2 } };
    expect(parseQuestions([whole, gaps, KEEPER])).toEqual([whole, gaps, KEEPER]);
    expect(parseQuestions([{ ...KEEPER, form: { about: 7, reasons: [] } }])).toBeUndefined();
    const picture = { vaultId: 'v1', path: 'drafts/a b.png' };
    const pictured = { ...KEEPER, form: { reasons: ['Fair.', ''], pictures: [picture, null] } };
    expect(parseQuestions([pictured])).toEqual([pictured]);
    // A mangled picture is none; the question stays.
    expect(parseQuestions([{ ...pictured, form: { reasons: ['Fair.', ''], pictures: [picture, { vaultId: 'a/../b', path: 'x.png' }] } }])).toEqual([pictured]);
    expect(draftOfQuestion(whole)).toEqual({
      title: KEEPER.q,
      question: KEEPER.q,
      about: 'Who looks after the store.',
      ifNothing: 'Nobody does.',
      options: [{ label: 'The family as a whole', reason: 'Fair.' }, { label: 'Individual squirrels', reason: '' }],
      recommended: 1,
    });
  });

  it('reads the answers of his turn; the same answer ticked twice is one, in order, and what he typed is his own', () => {
    expect(parseAnswers([{ q: 'Which?', ticks: [1, 0, 1], own: '  ' }, { q: 'Why?', ticks: [], own: 'Because.' }])).toEqual([
      { q: 'Which?', ticks: [0, 1] },
      { q: 'Why?', ticks: [], own: 'Because.' },
    ]);
    expect(parseAnswers([{ q: 'Which?', ticks: ['0'] }])).toBeUndefined();
    expect(parseAnswers([{ q: 'Which?', ticks: [0], own: 7 }])).toBeUndefined();
    expect(parseAnswers([])).toBeUndefined();
  });

  it('ride the meta comment both ways: her questions under her heading, his answers under his', () => {
    const note = noteOf([piaTurn('Two things are open.', { questions: [PLATFORM, KEEPER] }), askTurn('> Platform', { answers: [{ q: PLATFORM.q, ticks: [0, 1] }] })]);
    const turns = parseChatNote(note).turns;
    expect(turns[0]?.meta.questions).toEqual([PLATFORM, KEEPER]);
    expect(turns[1]?.meta.answers).toEqual([{ q: PLATFORM.q, ticks: [0, 1] }]);
    // A mangled list is nothing, never a half card; the rest of the turn stands.
    const mangled = parseChatNote(note.replace('"recommended":2', '"recommended":9'));
    expect(mangled.turns[0]?.meta.questions).toBeUndefined();
    expect(mangled.turns[0]?.text).toBe('Two things are open.');
  });

  it('composes his message: each question as a quote, the ticked answers and his own text under it, a blank line between the cards', () => {
    expect(answerText(PLATFORM, { ticks: [0, 1], own: 'Windows too, later' })).toBe('> Platform — macOS, Linux, or both?\nmacOS\nLinux\nWindows too, later');
    expect(answerText(PLATFORM, { ticks: [2] })).toBe('> Platform — macOS, Linux, or both?\nBoth');
    expect(answerText(PLATFORM, { ticks: [], own: 'Not yet.\nLet us talk.' })).toBe('> Platform — macOS, Linux, or both?\nNot yet.\nLet us talk.');
    expect(answerMessage([PLATFORM, KEEPER], [{ q: KEEPER.q, ticks: [0] }, { q: PLATFORM.q, ticks: [0, 1], own: 'Windows too, later' }])).toBe(
      ['> Who is the keeper?', 'The family as a whole', '', '> Platform — macOS, Linux, or both?', 'macOS', 'Linux', 'Windows too, later'].join('\n'),
    );
    expect(answerMessage([PLATFORM], [])).toBe('');
  });

  it('tells the model which of her questions he answered and which he did not', () => {
    expect(questionsBlock([PLATFORM, KEEPER], [{ q: KEEPER.q, ticks: [1] }])).toBe(
      'QUESTIONS YOU ASKED LAST TIME (cards under your last answer; the message above holds the answers).\nAnswered: Who is the keeper?\nNot answered: Platform — macOS, Linux, or both?',
    );
    expect(questionsBlock([PLATFORM], [])).toContain('Answered: none\nNot answered: Platform — macOS, Linux, or both?');
    expect(questionsBlock([PLATFORM], [{ q: PLATFORM.q, ticks: [0] }])).toContain('Not answered: none');
  });

  it('ride the ask payload when they are a plain list of answers, and are dropped when they are anything else', () => {
    const payload = { note: null, extraFiles: [], images: [], chatPath: null };
    const answers = [{ q: 'Which?', ticks: [1], own: 'Because.' }];
    expect(parseAskPayload({ ...payload, question: 'q', answers }).request.answers).toEqual(answers);
    expect(parseAskPayload({ ...payload, question: 'q' }).request.answers).toBeUndefined();
    expect(parseAskPayload({ ...payload, question: 'q', answers: 'yes' }).request.answers).toBeUndefined();
    expect(parseAskPayload({ ...payload, question: 'q', answers: [{ ticks: [1] }] }).request.answers).toBeUndefined();
  });
});
