# Text and languages

**Decision:** code never contains the text it shows ([ADR-0091](../../09_architecture_decisions/0091-i18n-catalog-for-the-new-surfaces.md)). It names the text by a **key**, and a **catalog** holds the English sentence for each key. Every catalog belongs to the building block that shows its texts: the core has one, each plugin brings its own, and Crew has one that it shares between its service, its browser pages and its plugin.

**Problem it solves:** a sentence written into the code cannot be translated, does not handle singular and plural, and gets a second wording in the next component. One catalog for the whole system would solve this too, but then a plugin could not be added or removed without changing the core ([INV-SYS-04](../README.md#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk)).

## Who does what

| Building block | Its part |
|---|---|
| `createI18n`, the shared translator | Finds the key, chooses the form for one or many, fills in values, formats numbers, dates and durations. The window and the main process use the same code, each with a copy of its own. |
| `setNames` and `setDefaultNames` | Fill in the name of the assistant, which is no translation: a plugin's name wins over the one from Settings, and that one over "Assistant". |
| Shell | Offers the translator to its components (`I18nService`) and templates (`I18nPipe`). |
| Plugin host | Reads the catalog of a plugin before the plugin starts and checks it (`readPluginCatalog`), adds it to the translator in both processes, and offers the translator through the SDK. |
| Plugin | Brings its catalog. Its keys begin with its id, or lie in an area that its manifest declares, as most of Crew's do. |
| Crew | Keeps one catalog for all its parts (`CREW_CATALOG`). The build adds it to the catalog of its plugin (`mergeCatalogs`). Mission Control adds it to the translator service it shares with the service window (`McI18n` in `libs/angular-text`). |

## How it works

```mermaid
flowchart LR
    CC["Catalog of the core"] --> T
    PC["Catalog of a plugin"] -->|"checked and added<br/>when the plugin loads"| T
    CR["Catalog of Crew"] -->|"added when<br/>the plugin is built"| PC
    T["createI18n:<br/>the translator"]
    T --> W["Shell and plugins<br/>in the window"]
    T --> M["Core and plugins<br/>in the main process"]
    CR --> MC["Mission Control,<br/>Crew's browser pages"]
```

*The catalogs stay apart in the source and meet in the translator while Drey runs.*

- **Loading.** The plugin host refuses a catalog that is damaged or holds a key of another owner. The plugin then counts as failed, Settings says why, and the other plugins go on. A plugin owns the keys under its id and under the areas that its manifest declares (`textAreas`). An area has one owner (`TextAreas`): one that holds a key of the core is refused, and of two plugins that meet, a shipped one goes before an installed one. The areas of Crew are reserved: no key of the core may lie in them, or an installed Crew would be refused.
- **A missing key or a missing value** never stops the window: the key itself appears on the screen. A development build also reports it once. An installed Drey reports it nowhere.
- **Formats.** Shared functions such as `formatNumber`, `formatDateTime` and `formatDuration` write numbers, dates and durations in the English way.

**Not in a catalog:** the content of notes, the instructions Drey gives to models, and log lines. The language of a workspace (in which language models write) and the spelling language are separate settings and do not change the window.

## What a building block must do

| You add | What to do |
|---|---|
| A text in the core | Add the key to the catalog of the core, `shared/i18n/catalog/en.json`, and use the key. |
| A plugin | Bring a file `strings.en.json` whose keys begin with the plugin's id. Declare the area of every other key in the manifest. Ask for texts through the SDK. |
| A date or a number | Use the shared functions, never the formatting of the browser. |

## Rules

| Rule | Why | Held by |
|---|---|---|
| **In a guarded folder no text stands in the code.** | One forgotten sentence would stay English forever. | `literal-guard.spec.ts`, for the folders listed in `test-support/look/drey-lists.ts` and `plugins/tickets/testing/look-lists.ts` as `literalFree` and for each file that carries the comment `i18n: catalog` |
| **A key that the code names exists.** | The user would otherwise read the key. | `catalog-reads.spec.ts`, for keys that are written out. It does not look into `packages/` and `shared/`, and it cannot see a key that is put together while Drey runs |
| **A plugin does not import the catalog code.** | It would carry a second translator that knows only half of the texts. | a lint rule |
| **The values passed fit the text.** | Otherwise the key appears. | *Nothing holds this.* |

## A second language

**Today** there is only English and no setting for it. The catalogs prepare a second language; they do not provide it. German, for example, needs:

1. a German file for the core, for Crew and for each plugin, and the places that expect exactly the English file must accept more than one (`SUPPORTED_LOCALES` and `loadCatalog` for the core);
2. a setting, and a translator that is built with the chosen language instead of always with English;
3. a restart or a new drawing of the window when the setting changes, because the language is fixed when the translator is built;
4. the texts that are not in a catalog yet, see below;
5. the texts of Chromium itself, which Drey pins to English today (`pinChromiumLanguage`).

## Deviations and debts

- **Many visible texts still stand in the code.** Among them are parts of the settings, the title bar, the calendar, the file history and the conflict dialog, the names of the core's commands, some native dialogs, parts of Mission Control, and texts of several plugins. A folder is guarded only once it has been moved to the catalog.
- **A few dates bypass the shared functions**, for example in the file history and in the Git panel.
- **An installed Drey does not record a missing key**, so nobody learns of it unless a user reports it.

## Architecture decisions

- [A catalog for the texts of the window](../../09_architecture_decisions/0091-i18n-catalog-for-the-new-surfaces.md)
