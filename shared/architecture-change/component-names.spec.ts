import { expect, it } from 'vitest';
import { namedComponents } from './index';

it('takes the names of components from the building block view and the pictures, and from nowhere else', () => {
  const page = [
    '# Saving', '', '`Intro` stands above.', '', '## Building block view', '', '`Saver` and `Queue.later()` write.', '', '### Inside', '', '| Name | Does |', '|---|---|', '| `Cell` | waits |', '',
    '```mermaid', 'graph LR', 'Boxed --> Drawn', '```', '', '```ts', 'Example', '```', '', 'Plain is a word.', '', '## Runtime view', '', '`Helper` runs.', '', '| `Row` | x |', '|---|---|', '| `Later` | y |',
  ].join('\n');
  const files = [
    { path: 'docs/architecture/saving/README.md', text: page },
    { path: 'docs/architecture/saving/parts.blocks', text: 'above: Outside: asks\nDrey / Saving\n  Desk [entry] *2: opens\n  Left, Right: two\n  --\nbelow: Under: gives files\n' },
    { path: 'docs/architecture/save.picture.json', text: '{ "lanes": [{ "title": "Lane", "blocks": ["Pictured", null, "Step.run"] }, null] }' },
    { path: 'docs/architecture/broken.picture.json', text: '{' },
  ];
  const named = namedComponents(files);
  expect(['Saver', 'Queue', 'Cell', 'Boxed', 'Drawn', 'Desk', 'Left', 'Right', 'Pictured', 'Step'].filter((name) => !named.has(name))).toEqual([]);
  expect(['Intro', 'Example', 'Plain', 'Helper', 'Row', 'Later', 'Outside', 'Under', 'Drey', 'Lane'].filter((name) => named.has(name))).toEqual([]);
});
