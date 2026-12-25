import { expect, it } from 'vitest';
import { namedComponents } from './index';

it('takes the names of components from the building block view and the pictures, and from nowhere else', () => {
  const page = [
    '# Saving', '', '`Intro` stands above.', '', '## Building block view', '', '`Saver` and `Queue.later()` write, `Marked` too, `small` not.', '', '### Inside', '', '| Name | Does |', '|---|---|', '| `Cell` | waits |', '',
    '```mermaid', 'graph LR', 'BoxedOne --> DrawnTwo', '  Word --> Marked', '```', '', '```ts', 'Example', '```', '', 'Plain is a word.', '', '## Runtime view', '', '`Helper` runs.', '', '| `Row` | x |', '|---|---|', '| `Later` | y |',
  ].join('\n');
  const files = [
    { path: 'docs/architecture/saving/README.md', text: page },
    { path: 'docs/architecture/saving/parts.blocks', text: 'above: Outside: asks\nDrey / Saving\n  SaveDesk [entry] *2: opens\n  LeftOne, RightOne: two\n  Errors: common\n  --\nbelow: Under: gives files\n' },
    { path: 'docs/architecture/save.picture.json', text: '{ "lanes": [{ "title": "Lane", "blocks": ["PicturedOne", null, "StepTwo.run", "Menu"] }, null] }' },
    { path: 'docs/architecture/broken.picture.json', text: '{' },
  ];
  const named = namedComponents(files);
  expect(['Saver', 'Queue', 'Cell', 'BoxedOne', 'DrawnTwo', 'Marked', 'SaveDesk', 'LeftOne', 'RightOne', 'PicturedOne', 'StepTwo'].filter((name) => !named.has(name))).toEqual([]);
  expect(['Word', 'Errors', 'Menu', 'small', 'Intro', 'Example', 'Plain', 'Helper', 'Row', 'Later', 'Outside', 'Under', 'Drey', 'Lane'].filter((name) => named.has(name))).toEqual([]);
});
