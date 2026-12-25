# You hear of news while Drey is closed

### Architecture change

- verdict: changes
- why: A part of Drey Service has something for you, but no Drey is open. Today you only find it when you look into the
  service window.
- asks: behaviour; false: "Icon and window hold nothing." in docs/architecture/building-blocks/drey-service/README.md
- asks: interface; missing: "A part can also give news (`ServiceNotice`), so that you hear of it while Drey is closed."
- new: PartNotices in electron/service-window; decides: which news of the parts are shown, each piece once; not: what is
  news, which the part says
- new: SystemNotices in electron/service-window; decides: how a notification of the operating system looks; not: when
  one is shown
- new: PluginHost.openRequested: gives the word of a clicked notification to the plugin that brought the part
- edge: TrayController -> PartNotices: look
- edge: PartNotices -> DreyLauncher: open
- change: ServicePartView: a part can also say how many things wait for you, and what is new
- change: trayVerdictOf: amber as soon as a part says that something waits
- change: DreyLauncher.open: can carry what Drey is to open
- change: PluginHost: keeps which plugin brought which part
- decision: ADR-0092 fits: the icon still shows what the service says and does no work of its own

<!-- page: docs/architecture/building-blocks/drey-service/README.md -->

```markdown
### The icon and the window

While the service runs, Drey's icon sits next to the clock with a dot.

| Dot | Means |
|---|---|
| green | The service runs. A part that rests counts as well. |
| amber | A part says that something waits for you. |
| red | Something in it has failed or did not start, or the service does not answer. The icon says what when the pointer is on it. |
| grey | The service has gone. A few seconds later the icon goes too. |

`trayVerdictOf` decides the colour, from the lock file and from what the service says about itself. Red comes before amber.

A part can also give news (`ServiceNotice`), so that you hear of it while Drey is closed. `PartNotices` shows each piece once as a notification without a sound, and one about the same thing takes the place of the earlier one. What a part lists at the first look after the icon has started counts as told. A click on the notification starts Drey or brings it forward, with the part and a word of that part on Drey's command line. Any program can write such a line, so Drey takes the word as data: it goes only to the plugin that brought the part, which looks it up among what it knows (`ctx.app.onOpenRequest`). Only an installed Drey shows these notifications, because Windows has to know their sender and only the uninstaller takes that entry away again.

A click on the icon opens the service window (`ServiceWindowController`). It has three pages: the components of the parts, their sessions, and the log. The sessions come from each part itself, with its own words around them, over an interface the contract describes (`ServicePartSessions`). The menu of the icon (`TrayController`) opens Drey, starts the service with Windows or ends it.

What stands there about a part, the part says itself ([`ServicePartView`](../../../../shared/plugin-api/service-view.ts)): the name, the line and the buttons of each component, blocks of figures below them, entries for the menu, and its rows in the settings. The shell asks for it with `GET /view` and sends a choice back with `POST /parts/<id>/choose`. It takes nothing unchecked: a piece that is not as the contract says is left out and logged once, and a row of another part's component is none. While a part does not answer, its last good view stands. A choice that asks first is taken to the part only when the window has said that the user agreed. `PartLooks` puts it together with the state the shell knows. While the service is gone, it draws what the part has said for that case. A part that says nothing is shown by the names of its components.

Icon and window hold nothing but which news were shown. Every number comes from the service, and every press goes back to it. So a crash of the icon harms no work, and hiding it in the settings does not stop the service.
```

<!-- end of pages -->
