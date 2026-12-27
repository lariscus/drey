import { describe, expect, it } from 'vitest';
import { placesSeen, seenPlaces, settlePlaces } from './change-parts';
import { writeChange } from './change-store';
import { MrsfSidecar } from './mrsf-sidecar';
import { placesOf } from './mrsf-types';
import { applySidecarOps } from './sidecar-ops';
import { proposeTrackedChanges } from './tracked-changes';

const NOTE = 'One is here.\n\nTwo is here.\n\nThree is here.\n';

function change() {
  const sidecar = MrsfSidecar.create('a.md');
  const id = writeChange(sidecar, NOTE, proposeTrackedChanges(NOTE, NOTE.replace('One', 'First').replace('Two', 'Second').replace('Three', 'Third')), { author: 'Editor', why: 'Ordinals.' }).id!;
  return { sidecar, id };
}
const proposed = (sidecar: MrsfSidecar, id: string): string[] => placesOf(sidecar.find(id)!).map((place) => place.proposed);

describe('settlePlaces', () => {
  it('takes one place out and leaves the others waiting as they are', () => {
    const { sidecar, id } = change();
    const before = placesOf(sidecar.find(id)!);
    settlePlaces(sidecar, id, [1], 'accepted');
    expect(placesOf(sidecar.find(id)!)).toEqual([before[0], before[2]]);
    expect(sidecar.find(id)!.resolved).toBe(false);
    const settled = sidecar.comments().find((one) => one.resolved)!;
    expect(settled).toMatchObject({ author: 'Editor', text: 'Ordinals.', x_drey_outcome: 'accepted', selected_text: 'Two' });
    expect(proposed(sidecar, settled.id)).toEqual(['Second']);
  });

  it('settles the change itself with its last place', () => {
    const { sidecar, id } = change();
    settlePlaces(sidecar, id, [0], 'rejected');
    settlePlaces(sidecar, id, [0, 1], 'accepted');
    expect(sidecar.find(id)).toMatchObject({ resolved: true, x_drey_outcome: 'accepted' });
    expect(sidecar.comments().map((one) => one.resolved)).toEqual([true, true]);
  });

  it('reaches the comment file as operations beside what others wrote there', () => {
    const { sidecar, id } = change();
    const file = sidecar.toString();
    sidecar.takeOps();
    settlePlaces(sidecar, id, [0, 2], 'rejected');
    const { text, missed } = applySidecarOps(file, 'a.md', sidecar.takeOps());
    expect(missed).toEqual([]);
    const read = MrsfSidecar.parse(text!);
    expect(read.ok && proposed(read.sidecar, id)).toEqual(['Second']);
  });
});

describe('placesSeen', () => {
  const { sidecar, id } = change();
  const places = placesOf(sidecar.find(id)!);
  const [one, two, three] = places;
  const seen = seenPlaces(places, ['1', '2', '3']);

  it('finds each place by its name, once', () => {
    expect(placesSeen(seen, [seen[2]!, seen[0]!])).toEqual([0, 2]);
    expect(placesSeen(seen, [seen[0]!, seen[0]!])).toBeNull();
  });

  it('finds one under another name by its words while no other says the same, then and now', () => {
    expect(placesSeen(seenPlaces([two!, three!], ['x', 'y']), [seen[2]!])).toEqual([1]);
    expect(placesSeen(seenPlaces([three!, three!], ['x', 'y']), [seen[2]!])).toBeNull();
    const same = seenPlaces([one!, one!], ['1', '2']);
    expect(placesSeen(seenPlaces([one!], ['2']), [same[0]!])).toBeNull();
  });
});
