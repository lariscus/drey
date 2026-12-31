# Flaky tests

## Method

Reproduce first: loop the suite (or the suspect specs) and run copies side by side with CPU burners (`node -e "while(true){}"`, 6 to 12 of them, up to the core count). Per flake find the work that outlives the test or the clock it races, fix its owner, repeat the loop under the same load. Raising a limit is only a last-resort circuit breaker, marked at the line.

```bash
node node_modules/vitest/vitest.mjs run --config vitest.plugins.config.mts <specs>
```

## Known causes (cited from code)

- **D-8:** oversubscription (one worker per core, many real git/dk processes on Windows) and work never awaited (`createEngine`, git children, `RunSupervisor` writes, a lost wake-up). Workers are capped; owners offer `idle()` / `ready`.
- **D-37:** a repaint replaced a node between locate and use; `boundingBox()` then answers null without failing.
- **D-44:** a spec scrolled before the first build's scroll-restore frame ran.
- **D-88:** `service.lock` writes shared one temp name and were unordered; rename over an open file fails `EPERM` on Windows.
- **D-89:** unordered `config.json` writes, a racing first load, and a closed engine whose subscriptions still wrote.
- **D-92:** a random port in a Windows-reserved range fails `EACCES`.
- **D-134:** real-process specs filled the unit workers and dk's 30 s write budget ran out; they belong to the `processes` project.
- **D-139:** a CLI whose input closed exits and the later tree-kill misses its children; `taskkill` returns before files are released.
- **D-182:** waiting on a pid alone can wait on a stranger; wait on pid plus creation time.
- **D-228:** specs that raced timers (CodeMirror `interactionDelay`, typing pause, parse budget of 50 ms), the first date of a process costing 3 to 4 s for time-zone detection, uncapped Angular workers, listeners left on a shared `document`.
- **D-195:** CodeMirror parses a new state for at most 20 ms; a spec reading parse-dependent DOM calls `forceParsing(view, view.state.doc.length, Number.POSITIVE_INFINITY)` first.
- **D-229:** the first date costs 3 to 4 s on a busy machine; the setup file `test-support/first-date.ts` pays it once per worker, so no spec warms it up by hand.
- **D-335:** a shell outlived its app launch and held `test-results/`, costing 13 min per later run.

## Rules for new tests

- An e2e spec starts the real Drey Service only when it asserts engine behaviour; desk UI uses the scripted engine.
- A process a test starts in its vault ends with the launch, by the app's quit or a record the sweep can prove is its own; never by "a process with a dead parent".
- Background work has an `idle()` / `ready` / returned promise; `close()` is done only when that work ended. Await shutdown before removing a temp dir; no `rm` retry loop.
- A shell-started worker is down when its whole tree let go of its pipes (`ReleasedSpawn` / `released()`); never swallow `EPERM`. Kill the tree before closing its input. Wait for a process by pid and creation time.
- Wait for an event or promise, not a clock; a poll's ceiling is the test's own timeout. Never sleep past a debounce or typing pause; to see that nothing comes, await the same completion. Configure away reflex guards (`interactionDelay: 0`).
- A file with several writers or readers is written through `atomicReplace` / `atomicWrite`, one write at a time, state updated only after it landed.
- A subscription that starts work has an owner that unsubscribes and awaits it.
- That a reader stays quick on a long text is a question of growth, not of seconds: `growsWithLength` (`test-support/growth.ts`).
- A temp folder may be named in a short form (`RUNNER~1`): a spec that compares paths with what git or the disk says takes `realpathSync.native` of it.
- Never pick a port by chance: listen on 0.
- Real-process specs live under `packages/` or `plugins/git/`, or are `*.process.spec.ts`; in `processes` no budget below 60 s and no short racing clock.
- A test whose result holds a clock time fakes the clock (`vi.useFakeTimers({ now, toFake: ['Date'] })`): two texts made one after the other can lie on both sides of a minute.
- Before a clock around the first HTTP answer or date string, write one date (`new Date().toISOString()`).
- Whatever goes on a shared `document` or `window` comes off at injector or file end; never assume first file in a worker.
- A guard scanning the tree states its own budget, marked as circuit breaker.
- A terminal spec waits for program output or the prompt, never text the typed command already echoes; produce bulk output from one process.
- In e2e act through an ancestor that survives repaints, in one `evaluate`; a tickets e2e seeds through `storeBoard`; count only commits your action produced (the engine commits at start); assert layout with `expect.poll`; script mock models from the owner's words, not the whole message.
- Open a document once and wait; a second open lands late on top of the next step.
- A spec beside others uses `workerPort(base)` or port 0; clipboard, global shortcut or OS focus users go into `SERIAL_SPECS`.

## e2e: wait for the state, not for a moment

A test waits for the state it needs, not for a moment another asynchronous path can replace.

- After a click that opens a note use `expectActiveNote(page, name)` (`e2e/fixtures/active-note.ts`): an old `.cm-content` satisfies "editor visible".
- A one-shot `count()` / `getAttribute()` on a surface still building is a snapshot: use `workRow(page, id, group)`.
- Assert an absence only after the thing was seen to start.
- Before acting on a view an outside change redraws, assert the guard where it lives, then the redrawn view.
- Poll the state that ends a retry instead of sleeping.
- Send chat messages through `sendFromComposer` (`e2e/fixtures/composer-send.ts`).
- Read a file the engine writes again when torn.

## Known load flakes (not fixed)

- **D-96:** a `dk` / `git` start exits `0xc0000142`; seen once, not reproduced. If seen again, record the time and check the System log for resource exhaustion.
- `src/app/services/settings.service.spec.ts`, the two debounced-save tests: one write too many or too few under load (about 1 in 100). The assertions print every `setConfig` stack: read it first.
- `editor-context-menu.spec.ts` (plain text clipboard rows): one 5 s timeout under burners before the worker cap; not seen since.
- **D-229:** each vitest worker pays the time-zone detection inside some test.
