export * from './host';
export * from './texts';
export * from './icons';

// Structure: the scenes of a document and the commands over them.
export { useScenes } from './structure/useScenes';
export {
  appendScene,
  dropScene,
  ensureStructureCommands,
  moveScene,
  moveSceneBy,
  sceneLabel,
  sceneSignature,
  setHeadingText,
  setSceneOmitted,
  setSynopsis,
  type SceneDrop,
} from './structure/structure-ops';

// Editing: the platform-free logic the script editor is built on.
export type {
  ScriptEditorHost,
  HostExecuteOptions,
  RemoteCursorInfo,
  EditorCursor,
  PlainPos,
  Unsubscribe,
} from './editing/editor-host';
export {
  SelectionStore,
  getSelectionStore,
  useEditorSelection,
  type EditorSelection,
} from './editing/selection-store';
export { plainToYIndex, yIndexToPlain } from './editing/positions';
export { cycleStyles, nextStyle } from './editing/style-cycle';
export {
  EMPTY_PARENS,
  beforeClosingParen,
  styleChange,
  type StyleChange,
} from './editing/parenthetical';
export {
  knownCueNames,
  matchCueNames,
  type CueMatches,
} from './editing/cue-names';
export { defaultSpellingPolicy, type SpellingPolicy } from './editing/spelling';
export { classifyPastedText, styleForRole } from './editing/paste-classify';
export {
  WUI_HTML_ATTR,
  WUI_MIME,
  collectSelection,
  parseClipPayload,
  readPayload,
  styleFor,
  toHtml,
  toPlainText,
  type ClipElement,
  type ClipPayload,
} from './editing/clipboard';
export { wuiDebug } from './editing/debug';

// The script editor (with its overlays) and the page view: written once;
// only the editor's low-level leaf (src/platform: EditorSurface with its
// measurement) differs.
export {
  ScriptEditor,
  type ScriptEditorProps,
  type SceneThumbnail,
} from './editing/ScriptEditor';
export { PageView, type PageViewProps } from './layout/PageView';

// The scene list, the index cards and the style picker: written once on the
// contract's components.
export { Navigator, type NavigatorProps } from './structure/Navigator';
export { IndexCards, type IndexCardsProps } from './structure/IndexCards';
export {
  ElementStylePicker,
  type ElementStylePickerProps,
} from './editing/ElementStylePicker';

// Layout: pages from the `writing_core` engine, and page geometry.
export {
  loadLayoutEngine,
  useLayout,
  type LayoutStatus,
  type UseLayoutOptions,
  type UseLayoutResult,
} from './layout/useLayout';
export {
  DEFAULT_PX_PER_IN,
  cssFontFamily,
  emuToIn,
  inkColor,
  pageGeometry,
  type PageGeometry,
} from './layout/geometry';
