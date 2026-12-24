# 0042. A browser tab shows its page in a separate web view of the main process

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner asked for a web browser that opens as a tab beside the notes, with
an address bar and a view for any web site. It was also meant as a step
towards planned features that show web content inside Drey, such as documents
in place, Copilot on the web and Jira.

A web page is content from strangers. Electron, which Drey is built on, has
two ways to show one:

- the `<webview>` element, which sits in the window's own page like any other
  element,
- `WebContentsView`, a surface that the main process (the part of Drey with
  access to the computer) lays over the window.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A page is kept apart from Drey, in process and session, and runs well.
- Drey builds on an interface that is supported.
- The page fits the split panes, docks, menus and dialogs with little code.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **`<webview>` element:** the page is part of the window's layout | B | **`WebContentsView`:** the main process lays a view over the window |
|---|:-:|---|:-:|---|
| Kept apart and fast | 2 | Heavier for each tab, weaker process model | **★ 5** | Real process and session isolation |
| Supported | 1 | Chromium officially discourages it | **★ 5** | The current, supported interface |
| Fits the layout with little code | **★ 5** | Clips, hides and stacks like any element, no new messages | 1 | Placed by code, hidden under every dialog, messages for everything |
| **Total** | 8 | | **★ 11** | |

## Decision

Each browser tab shows its page in a `WebContentsView` of its own, owned by
the main process.

Pages that nobody trusts need real isolation, and an element that Chromium
discourages is no base to build on. The price is code that places and hides the
view.

What follows for everybody who builds on it:

- The browser is a plugin
  ([ADR-0044](0044-runtime-plugin-system.md)). Its part in the window draws
  only the toolbar, the search field and an empty area, and reports where that
  area is. The page never enters the window's own page.
- A browser tab is a document without a file, with an address of its own that
  can never be the path of a note. It is moved, split and closed like any
  other tab, and closing it destroys its view.
- All browser tabs share one stored session, separate from Drey's own, so that
  a sign-in survives a restart.
- A page runs sandboxed, without Node and without a bridge to Drey, and every
  permission request is refused. It may load web and `about:` pages, and no
  files. A frame inside a page may also show what the page made itself and the
  built-in PDF viewer. A new window for a web address becomes a new browser
  tab. A mail address goes to the mail program only after a press or a key of
  the owner in the page.
- A web view is drawn above everything in the window. It is therefore hidden
  while something opens over the window, while a splitter or a dock is
  dragged, while the window is not in front, and while the tab reports a page
  that failed. Each dialog and menu has to report itself, and a test names one
  that does not.
- Text typed into the address bar that is no address becomes a search at
  DuckDuckGo. There is no setting for another search engine.
- Electron gives such a view no right-click menu and no search field of its
  own. Drey builds both.

## Consequences

- Untrusted pages run isolated, and Drey uses no discouraged element.
- A page follows its pane when a tab moves, without special handling. It
  trails by about one frame, which is why it is hidden during a drag.
- While a page has the keyboard, Drey's shortcuts do nothing, as in a normal
  browser. Search in the page is the exception.
- A click inside a page does not give its pane the focus. A click on the tab
  or the toolbar does.
- Cookies and other data of web sites stay on the computer, and Drey has no
  way to clear them.
