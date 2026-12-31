// `ScriptEditorHost` and its companion types live in `@sudobility/writing_core`:
// the host is an interface over the core document model, not over the editor
// UI. Re-exported here so this library's modules and barrel have one place to
// import them from. (Not to be confused with `WritingUiHost` in `../host`,
// the app services this library's components read.)
export type {
  ScriptEditorHost,
  HostExecuteOptions,
  RemoteCursorInfo,
  EditorCursor,
  PlainPos,
  Unsubscribe,
} from '@sudobility/writing_core';
