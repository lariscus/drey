import type { CompanionLayer, ProfileInForce } from '../../../shared/plugin-api';

/** What the owner tells whoever answers with the profile. */
export function profileLayer(profile: ProfileInForce | undefined): readonly CompanionLayer[] {
  const instructions = profile?.instructions.trim() ?? '';
  return instructions === '' ? [] : [{ id: 'profile', group: 'standing', text: `## How to work in this answer\n\nThe user set this for the profile "${profile!.name}", which answers here:\n\n${instructions}` }];
}
