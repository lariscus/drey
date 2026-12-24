import { describe, expect, it } from 'vitest';
import { engineStep } from './engine-step';

describe('engine lines as quiet step rows (req-452)', () => {
  it('splits verb, ticket and meta', () => {
    expect(engineStep('Paul started T-0004 · position 1 of 3')).toEqual({ name: 'Paul started', icon: 'play', target: 'T-0004', meta: 'position 1 of 3' });
  });

  it('drops the preposition before a ticket and picks the icon by the verb', () => {
    expect(engineStep('Handed you over to Paul on T-0004')).toEqual({ name: 'Handed you over to Paul', icon: 'arrow-right', target: 'T-0004' });
    expect(engineStep('Ben failed t-12 · red gate')).toMatchObject({ name: 'Ben failed', icon: 'circle-alert', target: 't-12' });
  });

  it('keeps a line without a ticket whole', () => {
    expect(engineStep('The Autopilot is paused')).toEqual({ name: 'The Autopilot is paused', icon: 'circle-check' });
  });
});
