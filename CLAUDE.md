# writing_ui

> **Git policy — never auto-commit or auto-push.** Run `git commit`, `git push`,
> or publish only when the user explicitly asks in that turn.

The screenplay writing surfaces' presentational UI for web and React Native
apps, from one source: the script editor, the page view, the scene
navigator, the index cards and the element style picker (each written once;
the one platform pair is the editable text surface), and the platform-free logic they
are built on. Each platform keeps what its old library did.
The apps keep routing, data fetching, auth and platform glue, and render
these components with props. Conventions shared by every product `_ui`
library: `~/projects/ui/docs/product-ui-conventions.md`
(`node ~/projects/ui/scripts/check-product-ui.mjs .` checks them).

- **Import UI only from `@sudobility/ui` subpaths.** No `react-dom`,
  `react-native`, platform packages, DOM elements, `window`/`navigator`,
  routers, i18n, auth, Firebase or DI; lint enforces it. The contract types
  (`~/projects/ui/src/<subpath>/contract.ts`) are what both platforms accept,
  so a typecheck here is the check for both. Need something the contract
  lacks? Add it to `@sudobility/components` and `@sudobility/components-rn`
  and regenerate the contract in `ui`; platform files only as a pair under
  `src/platform/`.
- **Host services come through `WritingUiProvider`** (`src/host.tsx`):
  `texts` (English defaults in `src/texts.ts`, the app maps its i18n onto
  them), `icons` (names in `src/icons.tsx`, defaults from the contract),
  `href`/`navigate`, and `notify` (shaped like `getInfoService().show`).
  Domain actions are ordinary props (`onJumpTo`, `onOpenScene`).
- Components read `useTexts()`, `useIcon()`/`<Icon>`, `useNavigation()` and
  `useNotify()`; never hard-code a user-facing string.
- Device differences branch on `UI_PLATFORM` or a capability from
  `@sudobility/ui/components` in the same file (the `WEB` constant in
  `ScriptEditor`, `PageView`, `Navigator`, `IndexCards` and
  `ElementStylePicker` picks each platform's controls and class strings; the
  default wording of `stylePicker.column` in `src/texts.ts`). A piece that cannot be written once is a platform pair
  under `src/platform/` (below: one today), kept as small as the difference: a pair that
  holds a whole component is wrong. Merging never removes behaviour: what the
  old web library or the old React Native library did, it still does.
- **Colours follow the design theme, dark mode included, on both
  platforms.** In components: the theme's semantic classes
  (`text-foreground`, `text-muted-foreground`, `bg-muted`, `bg-card`,
  `border-border`, `bg-primary/10`, `text-warning`, `text-destructive`), on
  React Native through NativeWind's `className` (the contract's components;
  `classed.native.ts` in the editor's leaf), never a `StyleSheet` colour. The class strings are written in the shared
  components and handed to the leaves; a leaf names no colour of its own
  (the one exception: the web tint of a note's anchor run,
  `hsl(var(--warning) / 0.28)`, an inline style in `EditorSurface.tsx`). In
  `editor.css`: the theme's CSS variables (`hsl(var(--card))`,
  `hsl(var(--warning) / 0.12)`, `var(--shadow-md)`). The desk is `--muted`,
  the paper `--card`, the ink `--card-foreground`. What stays in the
  stylesheet and is not a shared class, and why:
  - the desk, paper and ink of `.wui-editor`, `.wui-page`, `.wui-pageview`,
    `.wui-sheet`: `@media print` overrides them (white paper, black ink) and
    a host may override `--wui-bg` / `--wui-paper` / `--wui-ink`; a utility
    class would compete with both;
  - generated content: the scene number (`[data-scene-num]::before`), the
    continued mark (`[data-contd]::after`), the dual and OMITTED badges, the
    placeholder (`[data-placeholder]::before`). They must not be DOM inside
    the `contenteditable`; React Native draws the scene number and the
    continued mark as views (in the shared `ScriptElement`);
  - `:hover` of a page line and of the markers, the drag marks
    (`::before` / `::after`), `@font-face`, the fixed text rendering of the
    page (`font-kerning`, `caret-color`, `white-space`);
  - the web look of the editor overlays (`.wui-overlay`, `.wui-remote-*`,
    `.wui-comment-marker`, `.wui-storyboard-marker`, `.wui-type-hint`,
    `.wui-cue-*`): the overlays are shared components
    (`editing/EditorOverlays.tsx`) that name these classes under `WEB` and
    the theme's utility classes on React Native, so the web's markup and
    look stay what they were. The rules of the pieces that are the
    contract's `Pressable` are scoped under `.wui-overlay` and state their
    own `display`, so they outrank the reset utilities a `Pressable`
    carries.

  Shared as a class on both platforms: the tint of a commented element
  (`bg-warning/10`), the page view's note (`text-muted-foreground`), and
  everything in `Navigator`, `IndexCards` and `ElementStylePicker`.
  `tests/theme.test.ts` fails on a hex colour, `rgb()` / `hsl()` numbers, a
  palette class or a colour prop set to a literal anywhere in `src`. The
  exceptions, each content and not chrome (the test lists them):
  - a scene's, a revision set's, a collaborator's, a run's own colour: data,
    passed through as a style (`accent`, `--wui-rev-color`, `revisionMark`);
  - a template's plain black (`#000000`) is recognised by `inkColor()` and
    replaced by the page's ink, so script text is readable on dark paper; any
    other template or writer colour is kept;
  - `@media print`: a sheet prints white with black ink whatever the theme;
  - `.wui-remote-label`: white text on a collaborator's own colour
    (`--wui-remote-ink` overrides it).
- Source lives in `src/<area>/` folders, re-exported from `src/index.ts`.
  Tests live in `tests/<area>.test.tsx` and render through
  `tests/render.tsx`'s `renderWithHost`; `tests/memory-host.ts` is an
  in-memory `ScriptEditorHost` over a real `writing_core` document.
- Build is plain `tsc`; styling is Tailwind class names the host compiles
  (web apps scan `dist`, React Native apps scan `src` through the
  `react-native` export condition). Class names must be static strings, or
  Tailwind does not see them. The web script editor and page view are styled
  by `src/platform/styles/editor.css` (`wui-*` classes, theme variables);
  the React Native leaf keeps `StyleSheet`s for geometry only.
- Before a release, test against sibling working trees with
  `~/projects/ui/scripts/dev-sync.sh . ../<app>`. Never copy a dev-sync
  script into this repo.

## Areas

- `src/structure/`: `Navigator` and `IndexCards` (shared components: state,
  data, texts, structure, test ids, classes), `useScenes` and the structure
  commands (`structure-ops.ts`: `moveSceneBy` for the move buttons,
  `dropScene` for a drag). All edits go through `host.execute` with
  `writing_core` commands (`scene.setSynopsis`, `scene.move`, ...); this
  package never imports `yjs`.
- `src/editing/`: `ScriptEditor` (shared component: props, host
  subscription, the selection store's `focusEditor` / `applyStyle` /
  `reveal`, `initialCaret`, the page and its elements, scene numbers,
  continued marks, the comment tint, the placeholder, which overlays show,
  classes and test ids; `ScriptElement` in the same file is one memoized
  element: its look, runs, revision bar and web `data-*`);
  `EditorOverlays.tsx` (the overlays, each written once: `RemoteCarets`,
  `CommentMarkers`, `ThumbnailMarkers`, `CueList`, `TypeBubble`; they
  position themselves from plain geometry, `SurfaceMeasure`: an element's
  box and a caret's box in pixels from the top left of the desk's scrolled
  content, and never measure anything themselves);
  `ElementStylePicker` (shared component) over
  `style-picker.ts` (its styles, value and `apply`); `text-change.ts` (the
  one diff both editors read a native edit with); `input-commands.ts`
  (`createCommandController`: what every editor gesture does to the document,
  the one controller both script editors drive); `editor-marks.ts` (scene
  number labels, continued cues, open comment counts); and what else an
  editor needs that is not tied to a platform: the `ScriptEditorHost` types (from `writing_core`), the
  selection store, plain/Y position mapping, the Tab/Enter style cycle,
  parentheticals, cue-name completion data, the spelling policy, paste
  classification and the clipboard payload (parse and serialize only).
- `src/layout/`: `PageView` (shared component: the desk, the note, the
  sheets, and `PageLine` in the same file, one positioned line with its runs
  and revision mark: a `Box` with `onPressAt` and bare `Text`s whose place
  and font are a `DynamicStyle`; which lines are pressable, the offset a
  press points at, the web `data-*` and class hooks), `useLayout` (lazy `writing_formats` layout
  engine) and `geometry.ts`: everything about size and font, computed once
  as plain data for both platforms. Lengths are inches, font sizes points;
  a font family is a pair (`FontFamilies`: the CSS list and the one React
  Native name, from one table: `fontFamilies` for a template family,
  `faceFamilies` for a layout engine face). `blockLook` / `runLook` are how
  an element and a run are set in the editor; `lineBox` / `pageRuns` place a
  laid out line (`MIN_LINE_WIDTH_EMU`: no line narrower than a quarter
  inch); `DEFAULT_PX_PER_IN`; `wrapLines` / `caretBox` / `charWidthIn` place
  a caret from an offset (the React Native measurement, below). The
  components only convert: CSS inches on the web (a font size in CSS pixels,
  96 to the inch), `× pxPerIn` on React Native.
- `src/parts.tsx`: the small shared helpers: `pressOnly` (a button's press
  that does not reach the row or card around it), `fieldKeys` (Enter commits
  and Escape cancels an inline field), `PressText` (a text pressed to edit
  it: the contract's pressable `Text` with `pressRole='none'`, so it is a
  plain text that takes a press on both platforms, never a link or a tab
  stop; `bare as='div'` keeps the web's element and classes; pass
  `numberOfLines` on React Native only, the web truncates with classes).
  Everything else is the contract's `Box`, `Text` (`bare`: it takes the
  look its classes give it and inherits the rest), `Pressable`,
  `ScrollArea`, `Select`, `Image`, `Input`, `TextArea`, `ReorderList`,
  `ActionMenu` used directly.

## Platform pairs (`src/platform/`)

Only low-level pieces live here: a pair never holds a component's
structure, layout, colours or texts (those are in the shared component,
which hands the leaf class names and plain data). What cannot be written once has one interface (`<Name>.types.ts`) and two
internal implementations (`<Name>.tsx` web, compiled to `dist`;
`<Name>.native.tsx` React Native, read from `src` by Metro). Only the
component and its props type are exported; an app cannot reach a helper or a
suffixed file. Lint's platform rules are lifted in this folder only; texts
still come from `useTexts()`.

One pair; it exists for a reason the contract cannot remove:

- `EditorSurface` (leaves of the shared `ScriptEditor`): the editable text
  surface, its caret, and the measurement.
  `useEditorSurface` is the caret and selection glue (web: the DOM
  selection, restored after every render from `pendingSel`, DOM events
  through `input.ts`, IME composition, remounts; React Native: one
  controlled selection per input, text changes and key presses; both
  publish the local selection with `host.setLocalCursor`, throttled). Both
  drive `editing/input-commands.ts`. `EditorDesk` (the scroller),
  `EditorPage` (web: the `contenteditable`; React Native: the column),
  `EditorBlock` (web: `div.wui-el` with the look as CSS; React Native: a
  row with the margins in dp), `EditorText` (web: `span`s and the
  sentinel `br`; React Native: a `TextInput`), `EditorLabel` (static text
  set like an element). Web helpers: `input.ts`, `dom-positions.ts`,
  `clipboard.ts`, `web-surface.ts`, `dom-data.ts`.
  `surface.measure` (`SurfaceMeasure`) is the measurement leaf, the only
  thing the shared overlays know of the platform: `blockRect(elementId)`,
  `caretRect(pos)`, `focused`, `stamp` (changes when anything may have
  moved), and the cue list's `completion` handle and `completeCue`.
  - Web: DOM rects (`Range.getBoundingClientRect`), relative to the desk's
    scrolled content; exact.
  - React Native: an element's box is its `onLayout` box plus the page
    column's own `onLayout` position (exact; the overlays are children of
    the scrolled content, so no scroll offset is needed). A `TextInput`
    reports a selection offset and never where the caret is, so a caret is
    placed from the offset by `caretBox` (`layout/geometry.ts`): the text is
    wrapped (`wrapLines`) at the characters that fit the input's measured
    width, and the caret is at that line × the template's line height and
    that column × the character width. Exact for Courier as long as the
    native text view breaks lines where `wrapLines` does (at the last space
    that fits). It drifts when the platform breaks elsewhere (hyphens and
    other break opportunities; iOS and Android differ), with a proportional
    face (0.5 em is assumed), with wide or combining characters, with a
    system font scale, and it ignores right-to-left runs. Nothing of this
    has been seen on a device.
  - Keys of the cue list: the web's `input.ts` hands ArrowUp / ArrowDown /
    Escape / Enter to `completion`; on React Native a return (a newline in
    `onChangeText`) takes the highlighted name and goes on, a hardware
    keyboard's arrows and Escape reach it through `onKeyPress`, and a press
    on a name takes it.
  Why a pair: `contenteditable`, the DOM selection and IME against one
  `TextInput` per element; DOM ranges against `onLayout`.

What used to be pairs and is now shared code on the contract:

- `PageLine` (in `PageView.tsx`): a `Box` (`onPressAt`: where in the line
  the press landed and the line's drawn width, from which the pixels an inch
  takes on screen) with bare `Text`s; a run's place, font family, size,
  weight, style and decoration are its `dynamicStyle`.
- `Reorder`: the contract's `ReorderList as='ul'` / `ReorderItem`
  (`li[data-scene-id]` through `data`, `data-active` only on the navigator's
  active row, `reveal`, `draggable={false}` while a field is edited,
  `draggingClassName` / `beforeClassName` / `afterClassName` for the
  `wui-dragging` / `wui-drop-*` marks, `onReorder(from, to, { side })`,
  `onContextMenu(at)`, `onDoubleClick`, the scene's colour as
  `dynamicStyle.borderLeftColor` / `borderTopColor`; on React Native
  `hideMoveButtons` (the rows and cards bring their own, with their own
  test ids) and `columns` + `columnClassName` for the cards' widths). The cards
  pass `dropMarker={false}`: a card never has `data-active`, the drag's own
  mark included (the navigator's rows own the attribute through `data`).
- `Field`: the contract's `Input` / `TextArea` with `unstyled`,
  `stopPressPropagation`, `selectOnFocus` and `fieldKeys`.
- `Parts` (`Box`, `Pressable`, bare `Text`), `PointMenu` (the contract's
  `ActionMenu` with a point `anchor`, in `Navigator`; web only: React
  Native's row button acts at once. `density='compact'` and
  `itemClassName` give the old menu's small rows (6px 10px, 13px text, in a
  panel with a 4px inset); `passThrough` its behaviour: a press anywhere
  else closes it and still reaches what it landed on, and a right-click on
  another row moves the menu there), `Choice` (the design system's `Select`
  on the web, in `IndexCards` and `ElementStylePicker`; a `ScrollArea` of
  `Pressable` chips on React Native), `EditorOverlays`
  (`editing/EditorOverlays.tsx`), and `PageDesk` / `PagePaper` / `PageBand`
  of `PageParts` (in `PageView`).

What differs between the platforms inside the shared components is a
`WEB ? … : …` branch: the `⋯` menu button against ↑ / ↓ and a one-press
omit; the cards-across dropdown against the − / ＋ stepper; double-click
against a press to open a card; the style dropdown (with the shortcut in a
style's label) against the chip bar; the `wui-*` classes against the
theme's utility classes; the element that scrolls by a class (`nav`, the
page view's desk) against a `ScrollArea`; CSS inches against
density-independent pixels; the `wui-overlay` layer against overlays laid
straight into the scrolled content (a covering layer would take the
touches of the inputs under it).

The style picker's dropdown: after a choice the keyboard goes back to the
editor as the dropdown closes (`SelectContent onCloseAutoFocus`; closed
with Escape, the trigger keeps it), and a letter typed on the closed,
focused trigger is not a choice (`SelectTrigger onKeyDown` takes it before
the dropdown's type-ahead; Space, Enter and the arrows still open it). The
cue list's highlighted name follows the pointer (`Pressable
onHoverChange`). A disabled move button or chip is dimmed by its own
classes only (`dimDisabled={false}`).

No workaround of the contract is in use here. To keep when editing:

- The web e2e suite of `screenwriter_app` reads the web's test ids
  (`navigator`, `index-cards`, `nav-*`, `card-*`, `add-card`,
  `cards-across`, `style-picker`, `type-hint`, `cue-complete`,
  `cue-option`), the `li[data-scene-id]` rows, `data-active` and the
  `wui-*` classes (`.wui-nav-omitted`, `.wui-page`, `.wui-el`,
  `.wui-sheet`, `.wui-pl`, `.wui-gl`). Keep them. React Native carries
  `testID`s with the same names where there is a counterpart (plus
  `nav-row`, `nav-move-up` / `-down`, `card`, `card-move-earlier` /
  `-later`, `cards-across-fewer` / `-more`, `style-picker-<styleId>`,
  `remote-caret`, `comment-marker`, `storyboard-marker`).
- React Native helpers are `*.native.ts(x)` and are imported with the suffix
  inside `src/platform/` (`./classed.native`), since `tsc` has no platform
  resolution. A web helper and a native helper never share a base name (the
  checker would read them as a pair).
- Web styles and fonts: `src/platform/styles/editor.css` (the editor, the
  page view, and at its end the drag marks of the navigator and the index
  cards, whose layout and colours are Tailwind classes in the shared
  components) and
  `src/platform/fonts/` (Courier Prime, OFL). The components do not import the
  CSS; the web app does, once:
  `import "../node_modules/@sudobility/writing_ui/src/platform/styles/editor.css"`
  (a file path: the package `exports` is fixed by the template and has no CSS
  entry), after the design theme's CSS variables are on the page
  (`generateThemeCSS`). React Native apps link "Courier Prime" themselves.
- Tests: the web in `tests/platform-*.test.tsx` and
  `tests/structure.test.tsx` (jsdom; `tests/select-helper.ts` operates the
  design system's dropdown); `Navigator`, `IndexCards` and
  `ElementStylePicker` as React Native runs them in
  `tests/structure-native.test.tsx` (`UI_PLATFORM` mocked off the web; the
  contract's components are the web's there, so what is checked is what
  the shared code hands them); `ScriptEditor` and `PageView` as React
  Native runs them in `tests/editor-native.test.tsx` (the same way, the
  editor over the native side of `EditorSurface` and stand-ins for React
  Native's primitives; the stand-ins record what a `TextInput` is given,
  and a test lays the views out through their `onLayout` to check where the
  overlays land); the shared overlays over plain geometry on both platforms
  in `tests/overlays-spec.tsx` (run by `overlays.test.tsx` and
  `overlays-native.test.tsx`); and, under the real renderer, in
  `screenwriter_app_rn/__tests__/writingUiEditor.test.tsx` (which also
  requires that nothing `wui-` reaches React Native: pass a `wui-*` class
  only under `WEB`); the shared geometry (the caret from an offset
  included) and the text diff in `tests/geometry.test.ts`; the colours in `tests/theme.test.ts`.
- `react-dom` and `react-native` are optional peers and dev dependencies.

    bun run test:unit   # vitest (never `bun test`)
    bun run verify
