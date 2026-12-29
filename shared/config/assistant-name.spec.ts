import { describe, expect, it } from 'vitest';
import { seedIdentity, SEED_IDENTITY } from '../../packages/companion/src';
import { assistantNameOf, assistantNameProblem, normalizeAssistant } from './assistant-name';

describe('the name of the assistant', () => {
  it('is short and plain, and never the one that heads the owner’s messages', () => {
    expect(['Fennek', 'Jörg-Ole 2', '', 'x'.repeat(24)].map((name) => assistantNameProblem(name, 'max'))).toEqual([null, null, null, null]);
    expect(['x'.repeat(25), '# Fennek', 'a\nb: c', '-a'].map((name) => assistantNameProblem(name, 'max'))).toEqual(['form', 'form', 'form', 'form']);
    expect([assistantNameProblem(' user ', 'max'), assistantNameProblem(' Max ', 'max'), assistantNameProblem('Max', '')]).toEqual(['user', 'owner', null]);
  });

  it('is stored tidied, and empty for the shipped one or one that cannot be', () => {
    expect(['  Mr   Fennek ', 'Pia', 'User', 7].map(assistantNameOf)).toEqual(['Mr Fennek', '', '', '']);
    expect(normalizeAssistant({ name: 'Juno', formerNames: ['Fennek', 'Fennek', '*', 3] })).toEqual({ name: 'Juno', formerNames: ['Fennek'], speaksUp: true });
    expect(normalizeAssistant(undefined)).toEqual({ name: '', formerNames: [], speaksUp: true });
  });

  it('is told to the model, and the shipped one leaves the prompt as it is', () => {
    expect(seedIdentity('Pia')).toBe(SEED_IDENTITY);
    expect(seedIdentity('Fennek')).toContain('You are Fennek, the assistant in Drey,');
    expect(seedIdentity('Fennek')).toContain("you are Fennek, Drey's assistant, and");
  });
});
