# Browser

The Browser plugin shows web pages in a tab beside the notes. It is a small browser on purpose: address bar, back and forward, reload, search in the page and a right-click menu, but no bookmarks and no history list. It is a block of its own because it runs programs of strangers, and everything that keeps them away from the notes stands in one place.

This page opens the block *Browser* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- browser tabs: opening, restoring and closing them,
- one web view per tab, a separate surface with a process of its own, which the main process lays over the window,
- what a page may load and do,
- pointing at an element of a page, and the owner's note about it,
- reading what the owner types as an address or a search.

**It is not responsible for**

- tabs, panes and the saved session as such: the [Shell](../../shell/README.md),
- knowing when a dialog is open: the Shell, which tells the plugin,
- what becomes of a note about an element: the plugin that takes it decides,
- deciding when a page is read for a model: `PageReading` in the core does. Of the owner's own tabs it is the visible text, when a question needs it, and the element he picks and sends. Of the [Assistant's tabs](#the-assistants-tabs) it is the text of the page.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Tab kind `browser` | Shell | Draw, restore and close browser tabs |
| Command `browser.new`, File menu row, row of the rail's plus | Owner | Open a new tab (`Mod+Shift+B`) |
| `WebTabReader`, registered with `ctx.webTabs` | `PageReading`, `OwnTabs` and `OwnTabsUse` of the core | Read a page in a tab of the Assistant's and work with its form; list and read the tabs the owner has open, and use one he released |

**Uses**

| Neighbour | What for |
|---|---|
| [Shell](../../shell/README.md) | Documents and tabs, the session, the notice that the window needs the space |
| [Plugin host](../../plugin-host/README.md) | Messages between the two parts; the door `elementNotes`, where other plugins register to take notes |
| Web sites | The pages |
| Mail program | Links with an e-mail address that the owner clicks |

A browser tab is a document without a file. The core knows it by a key such as `browser://3`, which can never be the path of a note. So it is moved, split and closed like any other tab.

## Building block view

![The Browser consists of the tab registration, BrowserStore, mountBrowserTab, PointingStore and createAssistantBar in the window, and of BrowserViewManager, isAllowedAddress, PointingSession, AssistantTabs and NetworkGate in the main process](parts.svg)

*The window knows what a tab is about; the main process holds the page.*

### The tab registration

It registers the tab kind, the command and the menu entries, and connects the store with the messages from the main process (`BrowserEvent`). It saves the address and title of each tab with the session and restores them. A new way to open a tab belongs here.

### `BrowserStore`: the state of each tab

It owns the state of each browser tab: address, title, icon, loading, search, and whether the page crashed or did not load. It mints the tab keys and tells the main process to create or destroy a view. `normalizeAddress` reads typed text as an address or a search: `http://` or `https://`, `about:` and host names are opened, and a host without a scheme gets `https://`. An address of this computer, such as `localhost:3000`, gets `http://`, because a development server rarely has a certificate. Everything else, including `file:` text, goes to a search at DuckDuckGo, which cannot be changed.

### `mountBrowserTab`: the frame around a page

It draws the toolbar, the search field and an empty area where the page belongs. It measures that area in every drawn frame and sends a message only if it moved, so the page is in the right place again after a splitter was dragged. It hides the view when the frame goes away or the window needs the space. It also hides it when the page crashed or did not load, and says so in its place with one sentence (`loadFailureText`), because the view would cover it. The view keeps running while hidden.

### `PointingStore`: where he points, and the note

It knows in which tab the owner points, and keeps the note about the element he picked: his words, whom it goes to, and why it was not taken. A note on its way cannot be closed, and the same words sent again keep their id, so that a receiver takes them once. The note belongs to its tab and stays there when another tab comes to the front. `createNoteBox` draws it. The page has to step aside for that, so a picture of the page from the moment of the click lies under the note. That picture is for the window only and is never handed on.

### `BrowserViewManager`: the web views

It owns one web view per tab, with its restrictions, and binds them to the main window. It decides where a page may go and whether a view can be seen now. It hides all views when the window loses focus, is minimised or hidden. It also takes `Ctrl+F` out of the page and asks the frame to open the search. It tells web sites the languages that the owner has set in the operating system (`acceptLanguagesOf`), although Drey itself runs in English. A new permission or a new action on a page belongs here.

### `isAllowedAddress` and `isAllowedNavigation`: which addresses

They say which addresses a tab may load: `http`, `https` and `about:` pages, and in frames inside a page also the built-in PDF viewer and content the page made itself. They apply to every way in. A new kind of address belongs here, not in the address bar, which only affects comfort.

### `PointingSession`: the element he picks

It takes mouse and keys before the page gets them, and asks the page which element is there. It ends by itself. `readPicked` reads the answer as data of a stranger, and `pictureOf` cuts out the picture and paints over every form field. `closedPlaces` asks the debugger protocol where components stand that hide their inside from every script; it is used for nothing else. `holdMouse` keeps the page from a click that was still meant for Drey. The two scripts for pointing lie in `plugins/browser/page/`, and the build makes one file of each: `pointing.ts` for an isolated world, `hints.ts` for the page's own. A new detail of an element belongs in `describe` and in `readPicked`; without the second it is dropped.

### The Assistant's tabs

`AssistantTabs` holds the tabs in which the Assistant reads: which conversation reads in which one, and which of them the owner uses by now. Three stay open at most that he did not touch. `Reading` is the work on one page: load, wait until the page has built itself, look whether it needs the owner (`needOf`), take the text. `TabPage` is the page as `Reading` sees it, and `PageDriver` attaches playwright-core to it, only while the Assistant works. A new sign that a page wants a person belongs in `needOf`; a new action on a page belongs in `PageDriver`, which knows nothing of whose tab it is.

When the Assistant works with a page, `useControls` keeps the order: list the fields and buttons, ask the owner, compare, type, press. What may go without a question is decided in `form-rule.ts` alone (`isSearch`). `PageUse` does the single steps through `page/using.ts`, a third script in the page, which gives each field and button a name and lets a press reach only the button that was meant.

`TabNetwork` owns the store of these tabs and its only way out, the `NetworkGate`, a proxy on this computer. The gate decides, `Onward` connects: to the checked address, or through the proxy the system names. `ProxyDoor` lets Chromium give that proxy the Windows login, and `noWindowsLogin` keeps it from every site ([ADR-0199](../../../../09_architecture_decisions/0199-drey-reaches-the-web-through-the-proxy-the-system-names.md)). `BrowserViewManager` hears of both only as a `TabStore`. In the window, `createAssistantBar` draws the sign, *Continue* and *Stop*.

## Runtime view

### Opening a tab

```mermaid
sequenceDiagram
    participant S as BrowserStore
    participant C as Shell
    participant F as mountBrowserTab
    participant M as BrowserViewManager
    S->>C: add a document
    S->>M: create the view
    M->>M: load, still hidden
    C->>F: draw the tab
    F->>M: show at this rectangle
    M-->>S: title, address, loading
    S-->>F: draw them
```

The view exists before the frame, and appears when the frame says where. A restored tab comes back with its title and address and without a view: `BrowserStore` asks for the view when the tab is first mounted, and the Shell mounts nothing while the session comes back. So the start of Drey contacts only the site of a browser tab that is on screen ([INV-SYS-06](../../../README.md#inv-sys-06-nothing-leaves-the-machine-unasked); `state.spec.ts`, `browser-tab.spec.ts`, `plugin-doc-host.spec.ts`).

### A dialog opens over a page

```mermaid
sequenceDiagram
    participant C as Shell
    participant S as BrowserStore
    participant F as mountBrowserTab
    participant M as BrowserViewManager
    C->>S: the space is needed
    S->>F: hidden
    F->>M: hide the view
    C->>S: free again
    F->>M: show, measured anew
```

A web view is always drawn above everything the window draws, so it has to step aside. The same happens while a splitter or dock is dragged, because the view would follow too late. The right-click menu of a page needs none of this, because it is a menu of the operating system.

### The Assistant reads a page

```mermaid
sequenceDiagram
    participant C as PageReading, core
    participant A as AssistantTabs
    participant P as Page
    participant G as NetworkGate
    participant O as Owner
    C->>A: read this address
    A->>G: start, if no tab was open
    A->>P: load
    P->>G: every connection
    G->>G: look up, check, connect to what was checked
    A->>P: does it need somebody?
    opt it asks for a person
        A->>O: sign and card
        O->>P: does it
        O->>A: Continue
    end
    A-->>C: title, address, text
```

### The Assistant works with a page

```mermaid
sequenceDiagram
    participant C as PageReading, core
    participant U as useControls
    participant P as Page
    participant O as Owner
    C->>U: these values, this button
    U->>P: which fields and buttons?
    U->>U: may this go out unasked?
    opt it may not
        U->>P: outline the button
        U->>O: card with the whole form
        O-->>U: Allow once
        U->>P: which fields and buttons now?
        Note over U: anything different: nothing is done
    end
    U->>P: type
    U->>P: does the form hold just that?
    U->>P: press
    P-->>C: the page as it is then
```

While the owner is asked, nothing of Drey is attached to the page. Pointing and the Assistant's work exclude each other in a tab: the one that comes later waits or is refused.

### Pointing at an element

```mermaid
sequenceDiagram
    participant F as mountBrowserTab
    participant S as PointingSession
    participant P as Page, isolated world
    participant R as Receiver, another plugin
    F->>S: point
    S->>P: which element is at the mouse?
    Note over S: a click is taken here, the page gets none
    S->>P: describe it, and say where form fields are
    P-->>S: foreign data
    S->>S: check, cut, paint fields over
    S-->>F: the element and its picture
    F->>R: the note, after Send
```

If the page goes elsewhere, loads again, crashes or closes before the click, the session ends and nothing is handed over. After the click everything is read already, so a page that loads again by itself does not take the note away. If the owner opens another address, goes back or forward or reloads, the note closes.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Sign-ins, cookies and caches of web sites | A store of its own in Drey's user data folder | The owner signs in again |
| Sign-ins and cookies of the Assistant's tabs | A second store, `persist:assistant-tabs` | *Clear* in Settings empties it |
| Password and port of the gate | Memory | New at every start of the gate |
| Address of each open tab | The Shell's saved session | The tab is not opened again |
| A note that is not sent | Memory | The words are lost with the tab or with Drey |
| Title, loading state, reason of a failed load, search in the page | Memory | Title and state come back with the page, a search does not |

### Rules

##### INV-BROWSER-01 A web page has no reach into Drey

**The rule:** A page gets no bridge to Drey, no access to files and no permission. It sees neither Drey's own web store nor any vault.

**Why:** A page runs programs of a stranger. With the bridge of Drey's window it could read the notes ([the window has no reach of its own](../../../README.md#inv-sys-03-the-window-has-no-reach-of-its-own)). A check in the address bar would not help, because a page can move on by itself.

**How:** `BrowserViewManager` holds the rule for every view, in the main process. It creates the view in a sandbox, without Node and without a preload script, with a store of its own, and refuses every permission request. It checks an address at each way in: what the window sends, what a saved session holds, where a page goes, redirects and frames.

**Held by:** `view-manager.spec.ts`, for the addresses only. No test holds the sandbox, the missing preload script, the refused permissions or the handling of new windows. Check these by hand after a change to `create`, `preparePartition` or `wireSecurity`.

##### INV-BROWSER-04 A page of the Assistant's reaches nothing on this computer or in its network

**The rule:** Every connection of these tabs goes through `NetworkGate`, and that leads only to a site `SiteGate` let through. Closed are the private ranges, this computer's own addresses, public ones too, and the network each of them is in. Without the gate nothing is loaded. Not covered is what this computer cannot know: the outer address of the router, other networks of the home with public addresses, and behind a company's proxy a name that only the proxy can look up.

**Why:** A stranger's scripts could look around in the owner's network, and what they find would come to the model as the text of a page. Chromium's own question before a request is not enough: it asks nobody about the sockets of a service worker, WebRTC and WebTransport, and looks a name up a second time by itself.

**How:** The store of the tabs has the gate as its proxy, also for this computer's own names, and otherwise a proxy that does not exist. The gate listens on `127.0.0.1` only while a tab is open, and answers only who knows the password of this start. The question before a request (`webRequest`) is the second layer.

**Held by:** `network-gate.spec.ts`, `onward.spec.ts`, `site-gate.spec.ts`, `e2e/assistant-tab-network.spec.ts` with a hostile page over http and https and with a gate that dies, and `e2e/company-proxy.spec.ts` behind a proxy.

##### INV-BROWSER-06 Nothing is typed or pressed in a page that the owner did not allow

**The rule:** Before the first letter he sees the whole form, what it sends besides, the button and the site it goes to. What cannot be shown in full is not done. What is done after his yes is that and nothing else. A password, a code or a payment detail is never typed. Without a question goes only what is certainly a search, and only where he switched that on.

**Why:** Many pages send each letter at once, a form can book and pay, and a page can change while he reads the question.

**How:** `planOf` refuses secret fields, a field named twice and what the card cannot show. `isSame` compares the page after the yes with the one before, `isFilled` the form and its hidden values right before the press. The page's `Guard` swallows a press that would reach another element, and frames take none. `isSearch` judges from the page, never from what the model says about it, and `UnaskedCount` allows three searches for each message of his. `PostedForms` stops a form that is posted by a press nobody was asked about. *Continue* in the toolbar does not count as a yes.

**Held by:** `form-rule.spec.ts`, `page-use.spec.ts`, `using.spec.ts` beside them and in `page/`, `unasked-searches.spec.ts`, and `e2e/assistant-uses-page.spec.ts` with a page that changes its button, slides another one or a frame under the mouse and posts what looks like a search.

##### INV-BROWSER-07 A tab of the owner's is used only while his release holds there

**The rule:** The Assistant opens, fills in and presses in a tab of his only with a release for this chat, this tab and this origin, or for an app of his own on this computer. On a foreign site everything but a link that names no action is asked first. A step that leads to another origin is stopped before the request goes out, however often the page tries, and ends the release. His own press, key or scroll pauses the work, also in a page inside that one; only a press or a key in the page itself lets it leave its site.

**Why:** He is signed in there, so a press acts in his name, and a page can hold orders for the model.

**How:** `TabReleases` in the core makes a release only from his answer to a card it issued. `OwnWorkTabs` compares its origin with the committed address before every step, and its `Leash` stops `will-navigate`, `will-redirect` and new windows to elsewhere as long as he did nothing in the page since the last step, also when the release is over. `shown-control.ts` says what the model hears of a field. `own-rule.ts` alone says what goes without a question. `OwnTabsUse` asks `SiteGate` before the card, after it and before the text goes on.

**Held by:** `tab-releases.spec.ts`, `own-tabs-use.spec.ts`, `release-ends.spec.ts`, `own-work.spec.ts`, `own-rule.spec.ts`, `link-words.spec.ts`, `shown-control.spec.ts` and, in the real app, `e2e/assistant-uses-tab.spec.ts`.

##### INV-BROWSER-05 A blocked site is never read

**The rule:** From a tab of the owner's a text goes on only if `SiteGate` let its address through before and after, and the text itself comes from that address. A site on his list, a list that cannot be used, an empty file and Drey's own pages are closed.

**Why:** His tabs hold his bank and his mail, and a page can move at any moment, also between a check and the read.

**How:** `OwnTabs` in the core asks `SiteGate` and hands the pass to `OwnPages`. That reads only where the committed address of the tab is the one of the pass, takes the text together with `location.href` in the isolated world, and gives nothing if the tab went anywhere meanwhile. Then `OwnTabs` asks `SiteGate` again. `Pointing` asks before it begins and when an element was picked.

**Held by:** `own-pages.spec.ts`, `own-tabs.spec.ts`, `site-gate.spec.ts`, `blocked-sites.spec.ts`, `pointing-session.spec.ts` and, in the real app, `e2e/assistant-own-tabs.spec.ts`.

##### INV-BROWSER-03 Only the element he picks leaves a page, and never what stands in a form field

**The rule:** This is about pointing; for reading see [INV-BROWSER-05](#inv-browser-05-a-blocked-site-is-never-read). Only the picked element is taken, and none of a site on his list, without the content of a form field, in words and in the picture, and without the parameter values of the address. What comes back is data of a stranger, wherever it goes.

**Why:** A page can hold a password, and it can hold instructions for a model.

**How:** The page's scripts cannot reach the isolated world. `Typed` finds the fields and everything that acts as one. Where a field does not show what is typed into it, `shownAround` names the part of the page around it, which then counts as typed too. `textBelow` skips them, and nothing reads a field's value. `foreignAddress` keeps the names of parameters only, `withoutSecrets` does the same for addresses in every text of the page, and `foreignTitle` drops a title that is only the address. `readPicked` takes known fields only, checks their type and cuts their length. `pictureOf` paints over the fields on the pixels; without a clear answer where they are, or when they move meanwhile, there is no picture. What a page draws as plain text while somebody types cannot be told from its other text and is taken. In the note, the page's part is `foreign` and names its source ([ADR-0152](../../../../09_architecture_decisions/0152-a-change-is-asked-after-text-from-others.md)).

**Held by:** `pointing-session.spec.ts`, `page/pointing.spec.ts` and, with a hostile page in the real app, `e2e/browser-pointing.spec.ts`.

##### INV-BROWSER-02 A web page never covers the window's own dialogs and menus

**The rule:** While the window shows something that needs the space, while the layout is being dragged, or while the window is not in front, every web view is hidden.

**Why:** Otherwise a page covers a question such as "Save your changes?", and it can neither be read nor answered.

**How:** The core counts what is open and tells the plugins when the first thing opens and the last one closes. Each dialog and menu of the core has to report itself, with the directive `appOverlayGuard` or through `OverlayGuardService`. Dialogs that a plugin opens with `ui.showModal` are counted by the core. A menu that a plugin draws itself is reported with `ui.holdOverlay`. That hold is bound to the element and ends when the element is gone or hidden, because a menu goes in more ways than through its own close.

**Held by:** `overlay-guard.service.spec.ts` proves the counting, `state.spec.ts` that the tab store takes the notice, and `overlay-hold.spec.ts` that a hold ends with its element. `shared/overlay-guard.spec.ts` reads the templates of the app, `test-support/look/overlay-guard.spec.ts` the sources of app and plugins, and they name a dialog or menu that does not report itself.

#### What a page may do

| A page wants to | What happens |
|---|---|
| go to another web page | allowed for `http` and `https` |
| open a file, a file of a vault or another program | stopped, also through a redirect or a frame |
| show a PDF | allowed, in the viewer of the browser engine |
| open a new window | `http` and `https` become a new browser tab, an e-mail address is treated as in the next row, the rest is dropped |
| open an e-mail address | goes to the mail program, but only within two seconds after the owner pressed a key or the mouse in that page, and once for each press. A script of the page alone starts nothing |
| use camera, microphone or location, or send notifications | refused without asking |
| ask for a certificate of the owner's | he chooses one or none in a dialog that names the site, and the page in the tab when another site asks. The question goes with the page. The answer holds until Drey closes and is not stored. For every other page and worker, and while this plugin is off, the core sends none (`ClientCertificateDoor`) |
| remember a sign-in | allowed, in the one store of the browser tabs |

A crashed page process takes only the page with it. The tab says so and offers **Reload**. A page that could not be loaded is reported in the same place, with the reason: no connection, an unknown host, no answer, or a certificate that is not valid.

## Architecture decisions

**Each tab is a native web view, not an element of the window.** This gives the page its own process and session, and avoids the discouraged `<webview>` tag. The price is that the window must move the view, and hide it under every dialog. ([ADR-0042](../../../../09_architecture_decisions/0042-in-editor-web-browser-tab.md))

**The frame is drawn by the window, the page by the main process.** The two share only a short list of messages, so the page never enters the window's document. The price is that the position lags by about one frame. ([ADR-0042](../../../../09_architecture_decisions/0042-in-editor-web-browser-tab.md))

**All browser tabs of the owner share one stored session, separate from Drey's own.** A sign-in survives a restart and stays away from the vault. The price is that the data stays on the machine with no way to clear it in Drey, and a permission given would hold for every site. ([ADR-0042](../../../../09_architecture_decisions/0042-in-editor-web-browser-tab.md))

**Keys typed into a page stay with the page.** The window's keyboard shortcuts do not reach it, as in a normal browser. `Ctrl+F` is the one exception: `BrowserViewManager` catches it before the page does. The price is that Drey's other shortcuts do nothing while the page has the keyboard. ([ADR-0042](../../../../09_architecture_decisions/0042-in-editor-web-browser-tab.md))

**An element is picked in an isolated world, with the mouse taken by the main process.** The page can neither forge the pick nor hear the click, and it still gets no preload script. The price is that the outline stands in the page, where the page can notice it. ([ADR-0158](../../../../09_architecture_decisions/0158-main-points-at-an-element-of-a-web-page.md))

**The Assistant reads in tabs of its own, and they reach the web only through a gate.** Its pages see none of the owner's sign-ins, and none of his network. The price is a proxy inside Drey, and that these tabs stay empty behind a company proxy. ([ADR-0177](../../../../09_architecture_decisions/0177-the-assistant-reads-a-page-in-a-tab-of-its-own.md))

**The Assistant fills in and presses only after a yes to the whole form, and searches alone if the owner switched that on.** He sees what would be sent before a letter reaches the page. The price is one question for each form. ([ADR-0189](../../../../09_architecture_decisions/0189-the-assistant-works-with-a-page-only-after-a-yes-to-what-it-would-send.md))

**The Assistant reads the owner's own tabs without a question, except the sites on his list.** He asks and gets an answer. The price is that a site he forgot to enter can be read. ([ADR-0183](../../../../09_architecture_decisions/0183-the-assistant-reads-the-owners-own-web-tabs.md))

**The Assistant uses a tab of the owner's only after his release on a card.** It can go on where he is signed in, and try out his own apps. The price is a question before each form on a foreign site. ([ADR-0193](../../../../09_architecture_decisions/0193-the-assistant-uses-a-tab-of-the-owners-only-after-his-release.md))

## Risks and technical debt

- A hint at the source is there only in a development build. File and line come from Svelte, React up to version 18, Angular from 17.1 (for the component, not the place in its template) and tools that write `data-` attributes, such as Astro. Vue gives the file only, React 19 only the component's name.
- Inside a frame or a closed shadow root no single element can be picked, only the frame or the element that holds it.

- There is no button for the search in a page, only `Ctrl+F`.
- An address in the owner's own network without a scheme, such as `192.168.1.5`, gets `https://`. If the device answers there without a secure connection, the tab says so and suggests `http://`. If nothing answers at the port for secure connections, as with many devices, the tab says that the connection was refused or timed out, and suggests `http://` for a private IPv4 address and for names ending in `.local`, `.lan`, `.home.arpa` or `.internal`, not for other names.
- The sign-ins of the owner's own tabs cannot be cleared from within Drey.
- Whether a field is for a password or a payment is known by its kind and its words, in English and German. One that is named otherwise is not refused, but it stands on the card.
- Whether a page wants a person is known by the address of a check, a password field and the server's answer. An unknown check is read as an ordinary page, and the model has to notice it.
- `BrowserViewManager` is over the limit of 300 lines per file.
