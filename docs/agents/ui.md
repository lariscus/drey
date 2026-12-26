# UI / UX: the rules every surface shares

Read before any change a user can see, then only the area file of the surface:

| You change | Read |
|---|---|
| window, titlebar, rail, docks, panels, Files, centre column, tabs, status bar, Settings | [`ui-shell.md`](ui-shell.md) |
| how a document is shown or edited, folds, code colours, embeds, a ticket in View | [`ui-editor.md`](ui-editor.md) |
| a chat: transcript, tool steps, question cards | [`ui-conversations.md`](ui-conversations.md) |
| comments and suggested changes beside the text | [`ui-comments.md`](ui-comments.md) |

Philosophy and priorities where no rule decides: [`AGENTS.md`](../../AGENTS.md) § "Design philosophy".

## Text on screen

- **Everything displayed is English:** labels, placeholders, `title` / `aria-label`, errors, native dialogs, built-in template names. A German mockup or request describes layout and behaviour; translate its labels.
- **Strings are catalog keys** (core catalog or the plugin's `strings.en.json`), read through `i18n.t`, `I18nService` / the `t` pipe, `api.i18n` / `ctx.i18n`. No sentences assembled from parts, ICU plurals, `Intl` for numbers and dates, room for labels 40 percent longer (`test-support/look/literal-guard.spec.ts`, ADR-0091).
- **No unnecessary text:** no subtitles, taglines or hint lines a screen does not need.
- **Screenshots are English throughout**, the seeded vault and mocked model answers included.

## The visual system

- Flat, quiet surfaces: chrome labels are sentence-case sans (mono only for code, source mode, line numbers); panel controls are icon-only with `title` + `aria-label` (`.icon-btn`, `.seg`, `api.ui.icon`); panel fields carry no placeholder.
- **Modes:** Dark, Light, System; **Washi** is a palette on Light (`data-palette='washi'`). A colour token is set in every block of `src/styles.css` (Washi too) and must pass `shared/theme-contrast.spec.ts` (text 4.5:1). Never a colour literal in a component: use role tokens (`--success`, `--warning`, `--danger`, `--info`, `--needs-you`). Meaning never rides on colour alone.
- **Surfaces:** chrome `--surface-chrome`, content `--surface-content`, one quiet fill `--fill` for hover, selected and an open menu. An icon button that is on has no fill: its lines take `--toggle-on`, and its `title` says that it is on or what a press does now. No dividers inside a panel (the row line of a Settings card is the exception). Hairlines belong to the window frame and to seams: under the title bar, on the inner edge of the rail and of a side dock, above the status bar and the bottom dock, under a dock's icon strip, between stacked panels, along the tab row and between closed tabs, at a split; without them the areas run together on one surface. A separator is `--divider-faint` painted as a **border** (`width: 0; border-left`), never a 1 px box (fractional scaling doubles it). No accent bar on a selected row, no tab underline. The accent means "act here" or "this is on"; at most one primary button (`.btn.primary` / `.btn` / `.btn.quiet`) per surface.
- **Spacing** `--space-1..7` (4 px grid); **radii** `--radius-chip` 4, `--radius-control` 6, `--radius-card` 10 (floating things); circles and pills `50%` / `999px`; docked panels square. Guards: `test-support/look/spacing-scale.spec.ts`, `test-support/look/design-scale.spec.ts`.
- **Fields:** a text field keeps the 3:1 border `--field-border`. Only a field that something else of 3:1 identifies, such as the composer with its send button, goes without it.
- **Type:** chrome text `--fs-text` 14; panel/page titles `--fs-title` 14/600; `--fs-small` 12 only for the named secondary list (`small` in `test-support/look/drey-lists.ts`), in `--text-4`. No literal `font-size`, no `rem`. Content follows `--content-size` (`--fs-body`). Weight carries meaning: rows 400, titles and primary 600, never 700 in chrome. `--text-4` is the faintest ink for information.
- **Icons:** one set (18 px, stroke 1.5, round, 24 grid; chevrons 16), from `shared/icon-make.ts` / `<app-icon>` / `api.ui.icon`. No logo in the title bar.
- **Designed states:** empty = one upright line, maybe a quiet action; loading = three line placeholders after 400 ms; failed = one sentence, tinted glyph, *Retry*, no red box; done = the one toast (with *Undo*), a dialog only when there is something to decide. `<app-state>`, `ToastService`; plugins `api.ui.state` / `api.ui.toast`.
- **Outcome lines** take `.status-ok` / `.status-error` (ink only); neutral lines take neither.
- **Motion:** tokens `--dur-press/menu/fold/toast/dialog`, never over 200 ms, instant under reduced motion; new menus and dialogs join the motion block of `src/styles.css`. Every control has hover, pressed (`--press-bg`) and the one focus ring (`test-support/look/state-inventory.spec.ts`).
- **Nothing jumps:** an action that cannot be used now stays in its place, greyed, and its tooltip says why; it never disappears. Text that comes later or changes by itself has its place kept while it is empty, and the last known state stands while a new one is read.
- **A menu opens where it was triggered** (context menu at the pointer, dropdown at its control), never as a centred dialog; the pointer must reach every entry (no gap to submenus); click-opened menus close on outside click or Escape.
- **Shared edges:** 28 px menu rows with dimmed shortcut; every popover on the one menu surface (`--bg-input`, `--popover-border`, card radius, popover shadow), hovered entry `--hover-bg-strong`, separator `--divider-faint`; dialog widths `--dialog-w`, `-content`, `-review`, primary right, Escape closes; focus ring from `:focus-visible` only. One tooltip (`TooltipService`, from `title`); 6 px scrollbars whose thumb shows on `data-scroll-hover` / `data-scrolling`, never CSS `:hover`.
- **One working indicator** for a model at work: the blinking block (`.model-working`). Lights of running work pulse (`led-glow`); failed, idle, waiting and badges stay still.
- **Guards skip third-party files** (`test-support/look/files.ts`: dependencies, build outputs, plugin `vendor/`).
