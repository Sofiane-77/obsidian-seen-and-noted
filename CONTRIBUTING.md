# Contributing

Thank you for your help. A bug or an idea? [Open an issue](https://github.com/Sofiane-77/obsidian-seen-and-noted/issues). A theme? It is [one small file](themes/README.md). The rest of this page is for the code.

## Working on the code

You need Node.js 22. Clone the repository into `.obsidian/plugins/seen-and-noted` of a test vault, never the one with your real notes, then run `npm install` and `npm run dev`.

| Command | What it does |
|---|---|
| `npm run dev` | Rebuilds on change |
| `npm run check` | Types only |
| `npm run test` | All the unit tests |
| `npm run lint` | ESLint |
| `npm run build` | Types then the quick tests then `main.js`. Leaves out `tests/interrupted.test.ts`, which alone takes most of the time. It is what the Obsidian directory runs |
| `npm run build:full` | The same with all the tests. Run it before a commit: GitHub runs it on each change and for each release |
| `npm run smoke` | Opens the built plugin in a real Obsidian on a demo vault. Desktop and simulated mobile, English and French |
| `npm run smoke:interrupted` | Closes a real Obsidian in the middle of an operation on notes (closed the usual way, process killed, window loaded again, plugin turned off and on, simulated phone) then checks that "Undo" brings everything back. Needs `npm run build` |

Run the smoke test after a change to the start, the stop, the views or the writing of files. `OBSIDIAN_ASAR` picks another Obsidian version.

## Layout

```
src/main.ts           the host: the only file that knows which modules exist
src/core/             what has no word of any kind of media: start and stop, settings, themes, HTTP
src/modules/screen/   movies, series and anime
    module.ts         builds the module and links its parts
    sites.ts          the connections to the sites and how each may be asked
    commands.ts       commands, menus, links, code blocks
    watch.ts          what changes in the vault
    domain/           rules, with neither Obsidian nor interface
    providers/        one client for each site, given its way of sending
    services/         one for each kind of work
    ui/               views and windows
    texts/            en.ts and fr.ts
```

`tests/architecture.test.ts` keeps the frontiers:

- The core knows no module and a module knows no other module.
- Only `main.ts` imports modules and nobody imports `main.ts`.
- A domain only imports itself and the core.
- A service does not load the interface. When it has to draw or open something, it is given a function or it goes through `plugin.navigator`.
- No import cycle, types aside.
- Every window closes with its module.
- What writes a note knows no kind of note.

## Decisions and why

**The start of the plugin is apart from what it does.** `core/` loads the settings and the colors and starts the module. `modules/screen/` is all the rest. A failure at the start of one does not take the other with it, so the settings always open.

**A module is an Obsidian `Component`.** All it registers leaves with it, which is what lets it be turned off without reloading. Views, commands, ribbon icons, code blocks and links can only be registered by a `Plugin`, so each module holds an empty one, the `Registrar` in `core/module.ts`. Only public methods are used. If Obsidian offers better, only that file changes.

**Never two instances of a module.** The next one waits until the old one has finished writing and sending. There is no time limit, else a viewing could be sent twice. Requests for information are given up at the stop and sends are limited to 30 seconds. After a minute, a message says to restart Obsidian.

**An open Bases view keeps the old instance.** It says so and the tab is opened again at the next start.

**The notes are the only source of truth.** No database next to them: `Library` reads the cache of Obsidian.

**One way to change the properties of a title**, `services/noteStore.ts`. It changes only the properties asked and says how to take the change back. Restoring leaves alone what was changed since. It knows no kind of note. It is not the only code that writes: the merge writes the text and the links itself, with its own way back. Lists go through it only for the copy kept while a note is written. The pages of people and of episodes, exports and the calendar file are written directly. "Undo" covers none of them.

**Settings in one `data.json`.** The `screen` module keeps its keys at the root, which spared a migration of every install. Only `SettingsStore` writes the file and unknown keys are kept, so going back a version loses nothing. A copy of the settings to another vault does not turn modules on or off. When the file arrives from another device while a setting is changed here, the setting changed here stays and the file gets both.

## Conventions

- A change of the user goes through `titles.edit`, which records its way back. A change of many notes goes through `bulkRunner`, which refuses to start when its way back cannot be kept.
- An operation that writes several notes runs inside `notes.journaled`. The note store then notes the way back of each write before it, so it is still there when Obsidian is closed in the middle. A new way of writing in the note store has to do the same and `tests/interrupted.test.ts` gets the new operation.
- Obsidian empties a note before it fills it. Closed in between, even the usual way, it leaves the note empty. So the note store keeps a copy of each note while it is written (`services/noteCopies.ts`) and the next start puts the text back. It only does so when the writing was not seen to its end, the note was not touched more than a minute later and its text is really cut (`domain/cutShort.ts`). An existing note is therefore only written with `notes.process` or `notes.processProperties`, which `tests/architecture.test.ts` checks.
- Obsidian does one thing at a time on the disk, about 8 ms each on a computer. In an operation, the copy leaves with the line of the journal. Code that takes many notes back says which ones first (`notes.foresee`): their copies then leave 20 at a time.
- Several changes are taken back with `takeBack` (`services/takeBack.ts`): one that fails does not stop the others and stays to be asked again. Only the earlier changes of the same note wait with it.
- What the user does by hand meanwhile is not part of the operation. `bulkRunner.changeMany` marks the titles it changes (`inBatch`): a change of a title without the mark is neither grouped nor noted ahead. Code that writes outside `titles.edit` for a click of the user says so (`isByHand`). `tests/byHand.test.ts` gets each new thing that can be done by hand.
- A file of the plugin whose loss would be felt is a `JsonFile` with `withSpare()`: a copy is written first, so that a write cut halfway leaves one of the two whole. The journal is not rewritten: lines are only added to it.
- A new action that writes in notes gets a step in `tests/everyAction.test.ts`. Its snapshot is what users find in their notes: read a change of it before accepting it (`npx vitest run everyAction -u`). An action that "Undo" does not take back says why there.
- A change in what is sent to an account is tried in `tests/sending.test.ts`, on a site that already has things.
- A file of the plugin goes through `JsonFile`: what cannot be read is copied before anything is written over it.
- Work that can still write after a stop goes through `track`. The note store and `JsonFile` do it themselves.
- A request for information goes through `gated`. A send to an account does not: its answer must not be lost.
- A sensitive service declares what it asks of the module (`Pick<ScreenModule, …>`).
- Every word on screen is in both `texts/en.ts` and `texts/fr.ts`.
- `tests/goldenNotes.test.ts` records every file after each way of writing. Update its snapshot only when a change of what is written is wanted.

## What must not change

`tests/publicContract.test.ts` holds it: the plugin id, view types, command ids, protocols, the ribbon icon and its title, file names, storage keys, secret ids and the names of note properties. People also style the `seen-and-noted-*` classes.

## Known limits

- **JSON files are not written atomically.** The adapter of Obsidian cannot rename over a file. A cut in the middle is seen at the next read and the file is copied. Notes are not concerned. To revisit at the first real report.
- **Undo of a change of many notes**: if the disk refuses both the file and its journal, the way back only lasts until Obsidian closes.
- **Obsidian closed in the middle of an operation**: "Undo" takes back what was written. What the user did meanwhile stays. What the plugin writes by itself during that time, such as details fetched when a sheet opens, is taken back with it. Moving pictures to another folder is not covered: it can be run again.
- **An undo that fails** stays available until Obsidian closes and, with the history on, after that too. In a group, only the notes that failed are left: asking again finishes them. They stay behind the next operation (`domain/pendingUndo.ts`): undoing that one, then undoing again, gets to them and the history has a line for each. An undo that was stopped or cut stays the same way.
- **The journal costs** one read and one line per note: about 30% more on a change of 500 notes that needs no request.
- **A note cut while Obsidian writes it** gets its text back only if the plugin was the one changing it. What is typed in Obsidian, what another plugin writes and the links that Obsidian updates after a renaming are not covered: its "File recovery" core plugin keeps copies. Nor is a power cut that also takes the copy away.
- **An invalid entry** in an otherwise readable history is dropped without a word.
- **Two devices saving at once**: the last file wins.
- **The smoke tests use the mobile mode of Obsidian on a computer.** They do not cover Android WebView or iOS, memory, speed, the keyboard, sync or going to the background.
- **Views receive the whole module.** Finer injection would cost more than it gives.
- `module.ts` still holds small answers about the module besides building it. `sheet.ts` is large.
- The domain reads four choices through global functions (`useScale`, `useOwnStatuses`, `useOwnWords`, `nameStatuses`). To be passed in if one of those files moves to the core.
