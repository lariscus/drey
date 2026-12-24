import { describe, expect, it } from 'vitest';
import { NOTE_DECISION_RULE, NOTE_DECISION_RULE_NAMED, NOTE_PLAIN_WRITING_RULE, NOTE_REVIEW_COMMENT_RULE, NOTE_REVIEW_RULE, NOTE_VOICE_HEAD, noteVoice } from './note-voice';
import { ASK_SYSTEM, REVIEW_SYSTEM, askToolsSystem } from './ask-prompts';
import { OWNER_BRIEFING, OWNER_RULE_ONLY, PLAIN_WRITING, PLAIN_WRITING_NAME } from '../../../shared/owner-briefing';
import { conceptArchitect } from '../shared/concept-architect';
import { plainWritingFindings } from '../../../packages/companion/src/evals/plain-writing';
import { REVIEW_RULES } from '../shared/review-rules';

describe('Pia’s note voice', () => {
  it('req-664: settles that she does the writing on a note turn, whatever her identity says about the board', () => {
    expect(NOTE_VOICE_HEAD).toContain('Here you do the writing the owner asks for');
    // req-840: the patch for a stale copy of her identity is gone; the copy follows the shipped default.
    expect(NOTE_VOICE_HEAD).not.toContain('does not apply here');
  });

  it('opens the layer with the head, with and without the comment tools', () => {
    expect(noteVoice('suggest').startsWith(NOTE_VOICE_HEAD)).toBe(true);
    expect(noteVoice('off').startsWith(NOTE_VOICE_HEAD)).toBe(true);
  });

  it('req-835: the composer review is the review pass rules; without writing, the same rules as comments', () => {
    for (const rule of REVIEW_RULES) {
      expect(NOTE_REVIEW_RULE).toContain(rule);
    }
    expect(NOTE_REVIEW_COMMENT_RULE).toContain(REVIEW_RULES[0]);
    expect(NOTE_REVIEW_COMMENT_RULE).not.toContain('vault_edit');
    expect(noteVoice('comment')).toContain(NOTE_REVIEW_COMMENT_RULE);
    expect(noteVoice('suggest')).toContain(NOTE_REVIEW_RULE);
    expect(noteVoice('off')).not.toContain('review it the way a review pass does');
  });
  it('req-841: a decision put in front of the owner follows the one owner rule; it rides once, never beside a review rule', () => {
    expect(NOTE_DECISION_RULE).toContain(OWNER_BRIEFING);
    expect(NOTE_DECISION_RULE).toContain('An ordinary answer stays short.');
    expect(noteVoice('off')).toContain(NOTE_DECISION_RULE);
    // The concept skills' lead carries the rule already: the decision rule stays out.
    expect(noteVoice('off', true)).not.toContain(NOTE_DECISION_RULE);
    for (const review of ['suggest', 'comment'] as const) {
      expect(noteVoice(review)).not.toContain(NOTE_DECISION_RULE);
      expect(noteVoice(review).split(OWNER_BRIEFING).length - 1, review).toBeLessThanOrEqual(1);
    }
  });
  it('req-973: every note turn names plain writing for all it writes, and carries the rule once', () => {
    expect(NOTE_PLAIN_WRITING_RULE.startsWith(`${PLAIN_WRITING_NAME} holds for everything you write here`)).toBe(true);
    expect(NOTE_PLAIN_WRITING_RULE).toContain("what the note already says, the owner's own words included, stays as it is");
    expect(OWNER_BRIEFING.endsWith(PLAIN_WRITING.text)).toBe(true);
    for (const voice of [noteVoice('off'), noteVoice('suggest'), noteVoice('comment')]) {
      expect(voice).toContain(`- ${NOTE_PLAIN_WRITING_RULE}\n- When a flow`);
      expect(voice.split(PLAIN_WRITING.text).length - 1).toBe(1);
    }
    // On a concept the architect's layer carries the rule; the voice only names it.
    expect(noteVoice('off', true)).not.toContain(PLAIN_WRITING.text);
    expect(conceptArchitect()).toContain(PLAIN_WRITING.text);
    // A review pass (no review rule in the voice, the hand-over's REVIEW_RULES carry both): the decision line names the
    // owner rule and carries neither (D-287).
    expect(noteVoice('off', false, true)).not.toContain(PLAIN_WRITING.text);
    expect(noteVoice('off', false, true)).not.toContain(OWNER_RULE_ONLY);
    expect(noteVoice('off', false, true)).toContain(NOTE_DECISION_RULE_NAMED);
    // Named by its place, not its heading: an owner layer that rewrites the rule keeps the reference true.
    expect(NOTE_DECISION_RULE_NAMED).toContain('by the rule for texts addressed to the owner that the review hand-over gives');
    // A concept turn with a review rule: the architect's layer carries the briefing, the review rule keeps the rest.
    for (const review of ['suggest', 'comment'] as const) {
      expect(noteVoice(review, true)).not.toContain(OWNER_BRIEFING);
      expect(noteVoice(review, true)).toContain('review it the way a review pass does');
    }
  });

  it('req-973: the texts that carry the rule on a note turn show nothing it bans (the eval checker, no model call)', () => {
    const texts = [noteVoice('off'), noteVoice('suggest'), noteVoice('comment'), noteVoice('off', true), REVIEW_SYSTEM, askToolsSystem('notes/a.md')];
    for (const text of texts) {
      expect(plainWritingFindings(text), text.slice(0, 60)).toEqual([]);
    }
    // The one sentence ASK_SYSTEM shares with askToolsSystem lost its dash too; its fence example keeps the rest.
    expect(ASK_SYSTEM).toContain('Everything else is a Question, including a short confirmation');
  });
});
