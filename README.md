# @sudobility/writing_ui

The screenplay writing surfaces' UI components for web and React Native, built
on [`@sudobility/ui`](https://github.com/Sudobility/ui), and the
platform-free logic script editors share. Documents come from
`@sudobility/writing_core`; every component takes a `ScriptEditorHost`.

## Exports

- Host: `WritingUiProvider`, `useTexts`, `useIcon`, `Icon`, `useNavigation`,
  `useNotify`; `DEFAULT_WRITING_TEXTS`, `WritingTexts`, `WritingTextsOverride`;
  `DEFAULT_WRITING_ICONS`, `WritingIconName`, `IconComponent`.
- Structure: `Navigator` (scene list: jump, synopsis, reorder, omit),
  `IndexCards` (scene cards: cards across, add, heading and synopsis,
  reorder, open) and `ElementStylePicker`, each written once for both
  platforms on the `@sudobility/ui` contract; `useScenes`;
  commands `setSynopsis`, `setHeadingText`, `moveScene`, `moveSceneBy`,
  `dropScene`, `appendScene`, `setSceneOmitted`, `sceneLabel`,
  `sceneSignature`, `ensureStructureCommands`; types `NavigatorProps`,
  `IndexCardsProps`, `ElementStylePickerProps`, `SceneDrop`.
- Editing: `ScriptEditorHost` and its types;
  `getSelectionStore`, `useEditorSelection`, `SelectionStore`;
  `plainToYIndex`, `yIndexToPlain`; `cycleStyles`, `nextStyle`; `styleChange`,
  `beforeClosingParen`, `EMPTY_PARENS`; `knownCueNames`, `matchCueNames`;
  `defaultSpellingPolicy`; `classifyPastedText`, `styleForRole`; clipboard
  payload `collectSelection`, `toPlainText`, `toHtml`, `parseClipPayload`,
  `readPayload`, `styleFor`, `WUI_MIME`, `WUI_HTML_ATTR`; `wuiDebug`.
- Layout: `useLayout`, `loadLayoutEngine`; `pageGeometry`, `emuToIn`,
  `cssFontFamily`, `inkColor`, `DEFAULT_PX_PER_IN`, `PageGeometry`.

- `ScriptEditor` (`ScriptEditorProps`, `SceneThumbnail`) and `PageView`
  (`PageViewProps`): each written once for both platforms. The one
  platform pair (`src/platform/EditorSurface`) is the editable text surface
  with its caret and measurement (a controlled `contenteditable` on the
  web, a `TextInput` per element on React Native); the page view is the
  contract's boxes and texts, sized in CSS inches or density-independent
  pixels. Props only one platform can honour are
  optional and say so (`typeHint`, `onOpenComments`, `sceneThumbnails`,
  `onOpenSceneThumbnail`: web; `pxPerIn`: React Native). The leaf and
  its helpers are not exported.

## Wiring

Mount the provider once near the root, then render components with props.

### Web

```tsx
import { WritingUiProvider, Navigator } from '@sudobility/writing_ui';

<WritingUiProvider
  texts={texts}          // built from the app's i18n
  icons={icons}          // optional: the app's heroicons
  href={path => `/${lang}${path}`}
  navigate={navigate}    // React Router
  notify={(...a) => getInfoService().show(...a)}
>
  <App />
</WritingUiProvider>;

<Navigator host={host} onJumpTo={jumpTo} activeElementId={activeId} />;
```

Tailwind `content`: `./node_modules/@sudobility/writing_ui/dist/**/*.js`.

The script editor's and page view's styles and the Courier Prime faces ship
in `src/platform/`; import them once in the web app (a file path, since the
package `exports` has no CSS entry). Every colour in it is one of the design
theme's CSS variables (`hsl(var(--card))`, `--muted`, `--primary`,
`--warning`, …, as `generateThemeCSS` of `@sudobility/design` emits them), so
the editor follows the theme and dark mode; the app must have that theme CSS
on the page. `--wui-bg`, `--wui-paper` and `--wui-ink` override the desk, the
paper and the ink (for example to keep white paper in dark mode):

```ts
import '../node_modules/@sudobility/writing_ui/src/platform/styles/editor.css';
```

On the web `Navigator` and `IndexCards` reorder by drag-and-drop;
`Navigator` shows an omit / restore menu on right-click and from a row's `⋯`
button; `IndexCards` opens a card on double-click and picks the cards across
from a dropdown; `ElementStylePicker` is the design system's dropdown (after
a choice the keyboard goes back to the editor; a letter typed on the closed
dropdown is not a choice). On React Native
rows and cards have move buttons, a row has an omit / restore button, a press
on a card's body opens it, the cards across is a − / ＋ stepper and
`ElementStylePicker` is a bar of chips. These need no props.

### React Native

The same provider, with `navigate` wired to React Navigation. Metro reads
`src` through the `react-native` export condition; Tailwind `content`:
`./node_modules/@sudobility/writing_ui/src/**/*.{ts,tsx}` (and
`./node_modules/@sudobility/ui/src/**/*.{ts,tsx}`).

## Development

    bun install
    bun run verify
    ~/projects/ui/scripts/dev-sync.sh . ../<app>   # try it in an app before a release
