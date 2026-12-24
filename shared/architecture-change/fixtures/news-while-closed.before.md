# Drey Service

## Building block view

### The icon and the window

While the service runs, Drey's icon sits next to the clock with a dot.

| Dot | Means |
|---|---|
| green | The service runs. A part that rests counts as well. |
| red | Something in it has failed or did not start, or the service does not answer. The icon says what when the pointer is on it. |
| grey | The service has gone. A few seconds later the icon goes too. |

`trayVerdictOf` decides the colour, from the lock file and from what the service says about itself.

A click opens the service window (`ServiceWindowController`). It has three pages: the components of the parts, their sessions, and the log. The sessions come from each part itself, with its own words around them, over an interface the contract describes (`ServicePartSessions`). The menu of the icon (`TrayController`) opens Drey, starts the service with Windows or ends it.

What stands there about a part, the part says itself ([`ServicePartView`](../../../../shared/plugin-api/service-view.ts)): the name, the line and the buttons of each component, blocks of figures below them, entries for the menu, and its rows in the settings. The shell asks for it with `GET /view` and sends a choice back with `POST /parts/<id>/choose`. It takes nothing unchecked: a piece that is not as the contract says is left out and logged once, and a row of another part's component is none. While a part does not answer, its last good view stands. A choice that asks first is taken to the part only when the window has said that the user agreed. `PartLooks` puts it together with the state the shell knows. While the service is gone, it draws what the part has said for that case. A part that says nothing is shown by the names of its components.

Icon and window hold nothing. Every number comes from the service, and every press goes back to it. So a crash of the icon harms no work, and hiding it in the settings does not stop the service.

## Architecture decisions
