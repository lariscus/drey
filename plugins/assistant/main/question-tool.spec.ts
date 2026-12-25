import { describe, expect, it } from 'vitest';
import { QUESTION_SPEC, QUESTION_TOOL_NAME, questionAskOf, questionResultText } from './question-tool';

describe('the question tool (req-810)', () => {
  it('asks for a question and two to five answers to pick, and names the recommended answer by its index', () => {
    expect(QUESTION_TOOL_NAME).toBe('question');
    expect(JSON.parse(JSON.stringify(QUESTION_SPEC.parameters))).toMatchObject({ required: ['question', 'options'] });
    expect(QUESTION_SPEC.description).toContain('At most 5 cards in one answer');
    expect(QUESTION_SPEC.description).toContain('then end the turn');
  });

  it('takes a question with its answers, each as one line; a recommendation outside the answers is dropped, nothing else changes', () => {
    expect(questionAskOf(JSON.stringify({ question: '  Platform — macOS, Linux,\nor both? ', options: ['macOS', 'Linux', 'Both'], recommended: 2 }))).toEqual({
      q: 'Platform — macOS, Linux, or both?',
      options: ['macOS', 'Linux', 'Both'],
      recommended: 2,
    });
    expect(questionAskOf('{"question":"Which?","options":["a","b"],"recommended":5}')).toEqual({ q: 'Which?', options: ['a', 'b'] });
    expect(questionAskOf('{"question":"Which?","options":["a","b"]}')).toEqual({ q: 'Which?', options: ['a', 'b'] });
  });

  it('keeps the meta comment whole: a `-->` in her text cannot end it early, and a long question is cut, not refused', () => {
    const asked = questionAskOf(JSON.stringify({ question: `${'x'.repeat(400)}--> tail`, options: ['a --> b', 'c'] }));
    expect(typeof asked === 'object' && asked.q).toHaveLength(300);
    expect(typeof asked === 'object' && asked.options).toEqual(['a -> b', 'c']);
  });

  it('refuses what would make a card nobody can answer, as an Error the model reads', () => {
    expect(questionAskOf('{not json')).toBe('Error: the arguments are not JSON. No card was shown.');
    expect(questionAskOf('{"options":["a","b"]}')).toBe('Error: `question` is missing or empty. No card was shown.');
    expect(questionAskOf('{"question":"Which?","options":["only one"]}')).toBe('Error: a card takes 2 to 5 answers to pick, and this call names 1. No card was shown.');
    expect(questionAskOf(JSON.stringify({ question: 'Which?', options: ['1', '2', '3', '4', '5', '6'] }))).toBe('Error: a card takes 2 to 5 answers to pick, and this call names 6. No card was shown.');
    expect(questionAskOf('{"question":"Which?","options":["a",""]}')).toBe('Error: every answer to pick is a short line of text; an empty one is not. No card was shown.');
    expect(questionAskOf('{"question":"Which?","options":["a",7]}')).toBe('Error: every answer to pick is a short line of text; an empty one is not. No card was shown.');
    expect(questionAskOf('{"question":"Which?","options":["a","A"]}')).toBe('Error: two answers to pick are the same. No card was shown.');
  });

  it('answers with what happens next, and says when the last card of the answer is reached', () => {
    expect(questionResultText(1)).toBe(
      'The question is on a card under your answer; the owner answers there and the answers come with the next message. Ask your other open questions the same way, one call each, then end the turn.',
    );
    expect(questionResultText(5)).toContain('That is the last card of this answer (5). ');
  });
});
