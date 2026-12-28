import { describe, expect, it } from 'vitest';
import { parseChatNote } from './chat-note';
import { keyOfThing, thingOfKey } from './thing-key';

describe('the key of a thing', () => {
  it.each(['T-0028', 'a::b', 'a "quoted" 100% \\ id', 'two\nlines', 'ünï / x'])('comes back from the head of a chat note: %j', (id) => {
    const thing = { ability: 'demo.work', id };
    const { frontmatter } = parseChatNote(`---\nkind: chat\nabout: "${keyOfThing(thing)}"\n---\n`);
    expect(thingOfKey(frontmatter.about!)).toEqual(thing);
  });

  it.each(['', 'demo', '::x', 'demo::', 'demo::%zz'])('is none in %j', (key) => expect(thingOfKey(key)).toBeNull());
});
