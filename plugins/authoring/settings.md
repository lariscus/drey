# Settings

Part of the [plugin guide](../AUTHORING.md). The types are in [`shared/plugin-api/plugin-api.ts`](../../shared/plugin-api/plugin-api.ts).

| Your setting | Where it goes |
|---|---|
| A page of settings | [A page](#a-page) |
| One or two settings | the same call with [`placement: 'plugins'`](#one-or-two-settings) |
| Kept per workspace | [A card on the Workspace page](#a-card-on-the-workspace-page) |
| A prompt the user can replace | [A row under *Default prompts*](#default-prompts) |

## A page

```ts
api.ui.registerSettingsPage({
  id: 'note-tools',
  label: 'Note tools',
  hint: 'Word goal',
  description: 'Counts words and compares them with a goal.',
  entries: [{ key: 'note-tools.goal', label: 'Daily goal' }],
  mount: (body) => {
    const card = api.ui.settings.card();
    const row = card.row({ label: 'Daily goal', description: 'Empty means no goal.', key: 'note-tools.goal' });
    void api.settings.get<number>('goal').then((goal) => {
      row.number({ value: goal ?? 0, min: 0, onChange: (value) => void api.settings.set('goal', value) });
    });
    body.append(card.element);
    return () => card.element.remove();
  },
});
```

The page stands in the *Plugins* group of Settings, after *Panels and plugins* and sorted by `label`. The host draws the title (`label`) and the `description`; do not repeat them.

**A page saves at once.** There is no *Save* and no *Discard*, and the footer already says so. A text or number field reports a change when it is left or on Enter, not for each key. Keep values with `api.settings`.

**Build with `api.ui.settings`**, as the app's own pages do: a card per section, a row per setting with its name, at most one line of description and the control at the right.

- A row takes several controls, in the order you call them: `toggle`, `select`, `text`, `number`, `button`, `value`, `custom`.
- Write a description only where the name does not say it: a side effect, a limit, what an empty field means.
- `card.block(element)` puts free content across the card, for a list editor for example. Use it only where rows cannot say it.
- `card.headButton` puts a button at the right of the card's head.

**Width.** Every page has the same width, set by the host. Do not set your own `max-width`.

**Finding it.** The search field of Settings looks through name, hint and description of the page. List your settings in `entries` so that they are found one by one: a hit opens the page and scrolls to the row with the same `key`. A long page also names `sections`; give each card the matching `section`, and the list of pages shows them as entries. If you build an element without the builder, mark it with `data-setting-key` or `data-settings-section` yourself.

## One or two settings

`placement: 'plugins'` gives you no page. Your `mount` fills a section of *Panels and plugins* under your `label`, so build one card **without** a title. `entries` still work; `description` and `sections` are not shown.

## A card on the Workspace page

`ui.registerWorkspaceSettingsCard` adds a card for the workspace in front, with its `label` in the page's section list. `mount(el, workspace)` gets the workspace's main folder and its `docs:` folder and runs again when one of them changes. Give the builder card the `id` of your registration as its `section`. An `id` that is taken throws. Example: `plugins/tickets/renderer/settings/workspace-crew-card.ts`.

## Default prompts

`ui.registerDefaultPromptSource` adds rows to the *Default prompts* card of Settings → Assistant (`DefaultPromptRow`). `rows()` is read each time the card is drawn. Set `difference` only when Drey's default changed since the user replaced it: the row then says so and shows the two texts on request. With no rows from anybody there is no card.

## Content without the builder

For content in a `card.block`, and for older pages, the app's stylesheet `src/app/settings/settings-ui.css` styles plain elements and a few classes inside Settings:

| Class or element | For |
|---|---|
| `section` with `h3`, `.section-head`, `.section-hint` | a group, a head with an action, a hint under it |
| `.field` with `label` and `.field-hint`, `.field.sub` | one setting, and one that depends on the switch above it |
| `.switch-row`, `.switch-label`, `.switch-hint` | a checkbox with its explanation |
| `.row`, `.rows`, `.list`, `.cards` with `.card` | controls in a line, dense rows, divided rows, items with several fields |
| `.chips` with `.chip`, `.badge` | removable words, a state |
| `button.primary`, `button.ghost`, `button.link`, `button.link-danger` | actions |
| `.empty`, `.callout`, `.status-ok`, `.status-error`, `.status-pending` | nothing there, a note that needs attention, a result |
| `.mono`, `.mono-input`, `.narrow` | code, a code-like input, a control that should not fill the width |

Inputs, selects and checkboxes need no class. The rules weigh as little as one class, so your own prefixed rules win without `!important`. In a dialog from `ui.showModal` none of this applies.
