import { describe, expect, it } from 'vitest';
import { OWNER_RULE_ONLY, PLAIN_WRITING } from '../../../shared/owner-briefing';
import { REVIEW_HANDOVER_LEAD } from '../shared/review-handover';
import { ASK_ANSWER_SYSTEM, ASK_SYSTEM, REVIEW_SYSTEM, askToolsSystem } from './ask-prompts';
import { CONCEPT_BUILD, CONCEPT_SKILLS, CONCEPT_START, CONCEPT_START_TITLE } from '../shared/concept-skills';
import { conceptArchitect } from '../shared/concept-architect';
import { SENIOR_ARCHITECT_PROFILE } from '../../../shared/senior-architect';
import { NOTE_DIAGRAM_RULE, NOTE_REVIEW_COMMENT_RULE, NOTE_REVIEW_RULE } from './note-voice';
import {
  LINKS_RULE,
  REPO_LINE,
  REVIEW_TOOLS_LINE,
  SystemPromptInput,
  TOOL_RULES,
  systemLayers,
} from './system-prompt';

const VAULTS = [
  { id: 'test', name: 'TestVault', active: true },
  { id: 'docs', name: 'Docs', active: false },
] as const;

const BASE: SystemPromptInput = {
  mode: 'ask',
  tools: {},
  vaults: VAULTS,
  scopeVaultIds: null,
  now: new Date(2026, 9, 13),
};

/** The parts as the one context assembler joins them (`shared/llm` `assemble`): in order, a blank one left out. */
const joined = (input: SystemPromptInput): string =>
  systemLayers(input).map((layer) => layer.text).filter((text) => text.trim() !== '').join('\n\n');

const prompt = (over: Partial<SystemPromptInput>): string => joined({ ...BASE, ...over });

describe('systemLayers — the assistant’s parts of a note turn’s system message', () => {
  it('names its parts for the turn manifest: the architect, role, note voice, environment, tools, web, tool rules, orders, reports, guides, skills, links; a blank one is there to be left out', () => {
    expect(systemLayers(BASE).map((layer) => [layer.id, layer.group])).toEqual([
      ['concept-architect', 'identity'],
      ['role', 'identity'],
      ['note-voice', 'identity'],
      ['environment', 'standing'],
      ['tools', 'standing'],
      ['web', 'standing'],
      ['tool-rules', 'identity'],
      ['orders', 'identity'],
      ['reports', 'identity'],
      ['guides', 'standing'],
      ['skills', 'standing'],
      ['skill-open', 'identity'],
      ['links', 'identity'],
    ]);
    expect(systemLayers({ ...BASE, tools: { tasks: true } }).map((layer) => [layer.id, layer.text.trim() !== ''])).toEqual([
      ['concept-architect', false],
      ['role', true],
      ['note-voice', true],
      ['environment', true],
      ['tools', true],
      ['web', false],
      ['tool-rules', true],
      ['orders', false],
      ['reports', false],
      ['guides', false],
      ['skills', false],
      ['skill-open', false],
      ['links', true],
    ]);
  });
  it('req-844: a concept opens with the architect, in place of the other three views, and nothing else does', () => {
    const text = prompt({ concept: true });

    expect(text).toContain(conceptArchitect());
    expect(text).not.toContain(CONCEPT_BUILD);
    expect(prompt({ concept: true, tools: { build: true } })).toContain(CONCEPT_BUILD);
    expect(text.startsWith('## The architect')).toBe(true);
    expect(text).toContain(SENIOR_ARCHITECT_PROFILE);
    for (const skill of CONCEPT_SKILLS.slice(1)) {
      expect(text).not.toContain(skill.text);
    }
    expect(text).not.toContain('## Concept skills');
    expect(prompt({})).not.toContain('## The architect');
    expect(prompt({ concept: false })).not.toContain('## The architect');
    // No note is attached in answer mode: there is no concept to work out.
    expect(prompt({ mode: 'answer', concept: true })).not.toContain('## The architect');
  });

  it('req-844: the architect names no tool (ADR-0071); the four views stay the review profiles', () => {
    expect(conceptArchitect()).not.toMatch(/vault_|repo_|web_|crew_request|tasks_list/);
    expect(CONCEPT_SKILLS.map((skill) => skill.id)).toEqual(['architecture', 'product', 'ux', 'implementation']);
  });

  it('req-806: the start of a concept rides after the profile and the writing rule, in the owner\'s order, and never on a review pass', () => {
    const text = prompt({ concept: true, tools: { build: true } });
    expect(text).toContain(`### ${CONCEPT_START_TITLE}`);
    expect(text.indexOf(`### ${CONCEPT_START_TITLE}`)).toBeGreaterThan(text.indexOf(SENIOR_ARCHITECT_PROFILE));
    const steps = ['1. The idea.', '2. What exists.', '3. Build or install.', '4. What is open.', '5. The frame.', '6. The way.', '7. The concept.', '8. Build.'];
    for (const [index, step] of steps.entries()) {
      expect(text).toContain(step);
      if (index > 0) {
        expect(text.indexOf(step)).toBeGreaterThan(text.indexOf(steps[index - 1]!));
      }
    }
    // One answer is one step; the web is looked at only where the call reaches it (nothing leaves the machine unasked).
    expect(text).toContain('The first answer holds steps 1 to 3 and the first questions of step 4');
    expect(CONCEPT_START).toContain('each where this call reaches it');
    expect(CONCEPT_START).not.toMatch(/vault_|repo_|web_|crew_request|tasks_list/);
    expect(prompt({ action: 'review', concept: true })).not.toContain(CONCEPT_START_TITLE);
    expect(prompt({})).not.toContain(CONCEPT_START_TITLE);
  });

  it('opens with the role of the mode and always carries the date', () => {
    expect(prompt({})).toMatch(new RegExp(`^${ASK_SYSTEM.slice(0, 40)}`));
    expect(prompt({ mode: 'answer' }).startsWith(ASK_ANSWER_SYSTEM)).toBe(true);
    expect(prompt({})).toContain('Today is 2026-10-13 (Tuesday).');
  });

  it('names no tool and no tool rule when nothing is attached', () => {
    const text = prompt({});

    expect(text).not.toContain('You can call these tools');
    expect(text).not.toContain(TOOL_RULES);
    expect(text).not.toMatch(/vault_|tasks_list|template_|web_fetch|web_search|mcp__/);
    expect(text).toContain(LINKS_RULE);
  });

  it('lists exactly the attached tools, then the rules', () => {
    const text = prompt({
      tools: { tasks: true, external: { webSearch: false, webFetch: true, servers: false } },
    });

    expect(text).toContain('- tasks_list');
    expect(text).toContain('- web_fetch: what reaches outside the vault. Use it when');
    expect(text).not.toContain('web_search');
    expect(text).not.toContain('mcp__');
    expect(text).not.toContain('vault_search');
    expect(text).not.toContain('template_list');
    expect(text.indexOf('You can call these tools')).toBeLessThan(text.indexOf(TOOL_RULES));
  });

  it('says of the web what holds for this call, also where no tool is attached', () => {
    const ready = { webSearch: true, webFetch: true, servers: false };
    expect(prompt({ web: { ready, closed: 'button' } })).toContain('The web: set up, but off for this message');
    expect(prompt({ web: { ready, closed: null }, tools: { external: ready } })).not.toContain('The web:');
  });

  it('names of the external tools only those that are switched on', () => {
    const line = (external: { webSearch: boolean; webFetch: boolean; servers: boolean }): string =>
      prompt({ tools: { external } })
        .split('\n')
        .find((entry) => entry.includes('what reaches outside the vault')) ?? '';

    expect(line({ webSearch: true, webFetch: true, servers: true })).toMatch(
      /^- web_search, web_fetch and tools named mcp__<server>__<tool>: .*read a page with web_fetch before you rely on it\. Use them when/,
    );
    const searchOnly = line({ webSearch: true, webFetch: false, servers: false });
    expect(searchOnly).toMatch(/^- web_search: .*returns short excerpts only.* Use it when/);
    expect(searchOnly).not.toContain('web_fetch');
    const serversOnly = line({ webSearch: false, webFetch: false, servers: true });
    expect(serversOnly).toMatch(/^- tools named mcp__<server>__<tool>: what reaches outside the vault\. Use them when/);
    expect(serversOnly).not.toMatch(/web_search|web_fetch/);
  });

  const READ_ONLY = { vault: { write: 'off' as const } };
  const CONFIRM = { vault: { write: 'confirm' as const } };

  it('names the reading tools', () => {
    const text = prompt({ tools: READ_ONLY, scopeVaultIds: ['test'] });

    expect(text).toContain('- vault_list, vault_search, vault_read:');
  });

  it('says that nothing can be changed while writing is off', () => {
    const text = prompt({ tools: READ_ONLY, scopeVaultIds: ['test'] });

    expect(text).toContain('You cannot change files in the vault in this conversation.');
    expect(text).not.toContain('vault_edit');
  });

  it('states the write rule of each writing group', () => {
    const confirm = prompt({
      tools: { ...CONFIRM, templates: { write: 'auto' } },
      scopeVaultIds: ['test'],
    });
    const auto = prompt({
      tools: { vault: { write: 'auto' } },
      scopeVaultIds: ['test'],
    });

    expect(confirm).toContain('- vault_edit, vault_write, vault_move, vault_delete:');
    expect(confirm).toContain('A change to an existing note is written at once, and the owner can take it back. A new file, a move and a deletion are confirmed by the owner in a dialog.');
    expect(confirm).toContain(
      'A template_write or template_delete applies immediately, without confirmation',
    );
    expect(auto).toContain('A new file or a move happens at once');
    expect(auto).toContain('A deletion is always confirmed by the owner.');
  });

  it('keeps the open document out of the changing tools while the fence protocol is in use', () => {
    expect(prompt({ tools: CONFIRM, scopeVaultIds: ['test'] })).toContain(
      'The DOCUMENT of this conversation is changed with the Change reply form',
    );
    expect(prompt({ mode: 'answer', tools: CONFIRM, scopeVaultIds: ['test'] })).not.toContain(
      'The DOCUMENT of this conversation is changed',
    );
  });

  it('tells the model to search the vault itself: no section rides the user message (no Vault chip, owner 2026-12-20)', () => {
    const text = prompt({ tools: READ_ONLY, scopeVaultIds: ['test'] });

    // One wording for every turn: the prompt does not change with the question (req-349).
    expect(text).toContain('Search first, then read what you found before you answer.');
    expect(text).not.toContain('Vault context in the user message');
    expect(text).not.toContain('VAULT CONTEXT');
  });

  it('explains the vault argument only when several vaults are in scope', () => {
    const one = prompt({ tools: READ_ONLY, scopeVaultIds: ['docs'] });
    const both = prompt({ tools: READ_ONLY, scopeVaultIds: ['test', 'docs'] });
    const twoWithoutActive = joined({
      ...BASE,
      tools: READ_ONLY,
      vaults: [...VAULTS, { id: 'third', name: 'Third', active: false }],
      scopeVaultIds: ['docs', 'third'],
    });

    expect(one).not.toContain('`vault` argument');
    expect(both).toContain('leave it out to list or search all of them');
    expect(both).toContain('it defaults to the active vault (`test`)');
    expect(both).toContain('Results name a file as `id:path`');
    expect(twoWithoutActive).toContain('for a single file always pass it');
  });

  it('binds "the vault" to the scope; the sources do not depend on the question', () => {
    const withTools = prompt({ scopeVaultIds: ['docs'], tools: READ_ONLY });
    const withoutTools = prompt({ scopeVaultIds: ['test', 'docs'] });

    expect(withTools).toContain('The vault for this question: Docs (`docs`).');
    expect(withTools).toContain('is answered from the vault tools alone');
    expect(withoutTools).not.toContain('is answered from the vault');
    expect(withoutTools).toContain('means exactly these vaults');
  });

  it('is identical for every question of one chat: no retrieved text, the date at day precision', () => {
    const a = joined({ ...BASE, tools: READ_ONLY, scopeVaultIds: ['docs'], now: new Date(2026, 9, 13, 8, 0) });
    const b = joined({ ...BASE, tools: READ_ONLY, scopeVaultIds: ['docs'], now: new Date(2026, 9, 13, 21, 45) });

    expect(a).toBe(b);
  });

  describe('the document changed with the vault tools (milestone 78)', () => {
    const DOCUMENT = { path: 'notes/plan.md' } as const;

    it('replaces the whole-document reply form with vault_edit', () => {
      const text = prompt({ document: DOCUMENT });

      expect(text.startsWith(askToolsSystem('notes/plan.md'))).toBe(true);
      expect(text).toContain('call vault_edit with the document\'s path');
      expect(text).toContain('Your change is written into the document at once.');
      expect(text).toContain('- vault_propose: a change to an existing note that nobody asked for');
      const reply = prompt({ document: DOCUMENT, action: 'reply' });
      expect(reply).toContain('Each call waits as one change beside the document, with your why');
      expect(reply).not.toContain('vault_propose');
      expect(text).not.toContain('````document');
      expect(text).toContain(TOOL_RULES);
    });

    it('states no limit per section (req-675, prompt review F-3)', () => {
      const text = prompt({ document: DOCUMENT });

      expect(text).not.toContain('at most one per section');
    });

    it('with no vault in reach the tools reach the document only', () => {
      const text = prompt({ document: DOCUMENT });

      expect(text).toContain(
        '- vault_read, vault_edit, vault_write: they reach only the document of this conversation (`notes/plan.md`)',
      );
      expect(text).not.toContain('vault_search');
    });

    it('with the chip on the vault tools are listed, without the fence warning', () => {
      const text = prompt({ document: DOCUMENT, tools: CONFIRM, scopeVaultIds: ['test'] });

      expect(text).toContain('- vault_list, vault_search');
      expect(text).not.toContain('The DOCUMENT of this conversation is changed');
      expect(text).not.toContain('they reach only the document');
    });

    it('a vault that may not be written still leaves the document changeable', () => {
      const text = prompt({ document: DOCUMENT, tools: READ_ONLY, scopeVaultIds: ['test'] });

      expect(text).toContain(
        'Apart from the document of this conversation you cannot change files in the vault.',
      );
    });

    it('a call without a tool loop keeps the whole-document reply form', () => {
      const text = prompt({});

      expect(text).toContain('````document');
      expect(text).not.toContain('vault_edit');
    });
  });
});

describe('req-582 — Pia on notes: her note fragment and the comment tools', () => {
  it('speaks as no one of its own: the role says what the conversation is about, and the rules for notes ride it', () => {
    for (const mode of ['ask', 'answer'] as const) {
      expect(prompt({ mode })).not.toMatch(/\bYou are\b|\bAssistant\b/);
    }
    expect(prompt({})).toContain(NOTE_DIAGRAM_RULE);
  });

  it('asks for comments on a review only where vault_comment_add is attached, and lists the comment tools there', () => {
    expect(prompt({})).not.toContain('vault_comment_add');
    expect(prompt({ mode: 'answer' })).not.toContain(NOTE_REVIEW_RULE);
    const withDoc = prompt({ document: { path: 'a.md' } });
    expect(withDoc).toContain(NOTE_REVIEW_RULE);
    expect(withDoc).toContain('- vault_comments, vault_comment_add, vault_comment_reply, vault_comment_resolve');
    const withVault = prompt({ mode: 'answer', tools: { vault: { write: 'off' } }, scopeVaultIds: ['test'] });
    // req-835: writing off — the same rules, every finding a comment, no vault_edit named.
    expect(withVault).toContain(NOTE_REVIEW_COMMENT_RULE);
    expect(withVault).not.toContain(NOTE_REVIEW_RULE);
    expect(withVault).toContain('vault_comment_add');
    const writable = prompt({ mode: 'answer', tools: { vault: { write: 'auto' } }, scopeVaultIds: ['test'] });
    expect(writable).toContain(NOTE_REVIEW_RULE);
  });
});

describe('req-675 — the owner\'s action sets the rules (review M-4, prompt review F-2)', () => {
  it('the answer to a reply (req-699) carries no review rule and names no tool to open a thread', () => {
    const reply = prompt({ action: 'reply', document: { path: 'a.md' } });
    expect(reply).not.toContain(NOTE_REVIEW_RULE);
    expect(reply).not.toContain('vault_comment_add');
    expect(reply).toContain('- vault_comments, vault_comment_reply, vault_comment_resolve: the comment threads on a note');
    expect(reply).toContain(NOTE_DIAGRAM_RULE);
  });

  it('a composer turn keeps the review rule, scoped away from the answer to a reply', () => {
    const ask = prompt({ action: 'ask', document: { path: 'a.md' } });
    expect(ask).toContain(NOTE_REVIEW_RULE);
    expect(NOTE_REVIEW_RULE).toContain('(not when he answers in a comment thread)');
  });
});

describe('req-698 — a review pass', () => {
  it('has its own role, names the tools that read, suggest and open a thread, drops the composer review rule and the architect', () => {
    const review = prompt({ action: 'review', concept: true, tools: { review: true } });
    expect(review).toContain(REVIEW_SYSTEM);
    expect(review).toContain(REVIEW_TOOLS_LINE);
    // req-829: a pass's findings are suggestions; the composer's "comments, never edits" rule stays out.
    expect(review).not.toContain(NOTE_REVIEW_RULE);
    expect(REVIEW_TOOLS_LINE).toContain('vault_edit');
    expect(review).not.toContain('vault_write');
    expect(review).not.toContain('vault_comment_reply');
    expect(review).not.toContain('## The architect');
    expect(review).not.toContain('Change form only');
  });

  it('without a tool loop a review pass names no tool and carries no review rule', () => {
    const bare = prompt({ action: 'review' });
    expect(bare).toContain(REVIEW_SYSTEM);
    expect(bare).not.toContain('vault_comment_add');
  });

  it('a composer turn on the same concept is the architect\'s', () => {
    expect(prompt({ action: 'ask', concept: true, document: { path: 'a.md' } })).toContain(conceptArchitect());
  });
});

describe('req-611 — the repository tools', () => {
  it('are named only on a call that offers them', () => {
    expect(prompt({})).not.toContain('repo_list');
    const withRepos = prompt({ tools: { repos: true } });
    expect(withRepos).toContain(REPO_LINE);
    expect(withRepos).toContain(TOOL_RULES);
  });

  it('req-684: names the build tool only when it is attached', () => {
    expect(prompt({ tools: { crew: true, build: true } })).toContain('- build: when the owner asks to build or implement something');
    expect(prompt({ tools: { crew: true } })).not.toContain('- build:');
    expect(prompt({ tools: { build: true } })).toContain('You can call these tools');
  });

  it('req-746: names propose_view only when it is attached, and says she changes no view that exists', () => {
    const text = prompt({ tools: { views: true } });
    expect(text).toContain('You can call these tools');
    expect(text).toContain('- propose_view: when the owner asks for a view');
    expect(text).toContain('For a change to a view that exists, propose a new one');
    expect(prompt({ tools: {} })).not.toContain('propose_view');
  });

});

describe('plain writing in the document chat (req-973)', () => {
  it('rides once beside ASK_SYSTEM and askToolsSystem, through the note voice, and once on a concept and a review pass', () => {
    const count = (text: string): number => text.split(PLAIN_WRITING.text).length - 1;
    const bare = prompt({});
    expect(bare.startsWith(ASK_SYSTEM)).toBe(true);
    expect(count(bare)).toBe(1);
    const withDoc = prompt({ document: { path: 'a.md' } });
    expect(withDoc.startsWith(askToolsSystem('a.md'))).toBe(true);
    expect(count(withDoc)).toBe(1);
    expect(count(prompt({ document: { path: 'a.md' }, concept: true }))).toBe(1);
    // A review pass: the hand-over's review rules carry it (built in the renderer), so the system prompt carries none.
    expect(count(prompt({ document: { path: 'a.md' }, action: 'review' }))).toBe(0);
  });

  it('D-287: a review pass carries the owner rule once, in its hand-over; the system prompt does not', () => {
    const owner = (text: string): number => text.split(OWNER_RULE_ONLY).length - 1;
    const system = prompt({ document: { path: 'a.md' }, action: 'review', tools: { review: true } });
    expect(owner(system)).toBe(0);
    expect(owner(`${system}\n\n${REVIEW_HANDOVER_LEAD}`)).toBe(1);
  });
});
