import type { MutableRefObject, ReactNode } from 'react';
import type { PlainPos, ScriptEditorHost } from '../editing/editor-host';
import type { BlockLook, RunLook } from '../layout/geometry';

/**
 * The low-level pieces the shared `ScriptEditor` (src/editing) is built
 * from: the editable text surface and its caret. The editor decides what is
 * on the page and how each element looks (plain data: inches, points, class
 * names); a leaf only draws it and reports what the writer does.
 *
 * - Web: one controlled `contenteditable` holds every element; the DOM
 *   selection is the caret; DOM events (beforeinput, keys, IME composition,
 *   clipboard) become commands.
 * - React Native: one `TextInput` per element; its selection is the caret;
 *   its text changes and key presses become commands.
 *
 * Both drive the same command controller (`editing/input-commands.ts`).
 */

export interface EditorSurfaceOptions {
  host: ScriptEditorHost;
  readOnly: boolean;
  /** An element's type was changed from the keyboard (the type hint flashes). */
  typeChanged?(elementId: string): void;
}

/** A selection inside one element's own text input. */
export interface BlockCaret {
  start: number;
  end: number;
}

/** A box in the overlays' coordinates: pixels from the top left of the desk's scrolled content. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the input glue needs of an open list of character names, to give it the keys that operate it. */
export interface CueCompletion {
  move(delta: 1 | -1): void;
  /** The highlighted name, or null when none is. */
  current(): string | null;
  close(): void;
}

/**
 * The measurement leaf: where things are on the page, as plain geometry.
 * The shared overlays (`editing/EditorOverlays`) position themselves from
 * it and know nothing else about the platform.
 *
 * - Web: DOM ranges and rects (`Range.getBoundingClientRect`), exact.
 * - React Native: each element's `onLayout` box, and a caret placed from the
 *   offset through the shared line layout (`layout/geometry.ts`
 *   `caretBox`): an estimate, see `EditorSurface.native.tsx`.
 */
export interface SurfaceMeasure {
  /** Changes whenever anything measured may have moved (scroll, resize, layout, mount). */
  readonly stamp: string;
  /** The editor has the keyboard. */
  readonly focused: boolean;
  /** The box of an element; null when it is not laid out. */
  blockRect(elementId: string): Rect | null;
  /** The caret at a position (`width` 0); null when it cannot be placed. */
  caretRect(pos: PlainPos): Rect | null;
  /** Set by the open list of character names, so the input glue hands it the keys; null otherwise. */
  readonly completion: MutableRefObject<CueCompletion | null>;
  /** Take a name from the list: what was typed of the cue becomes the name. */
  completeCue(name: string): void;
}

/**
 * The caret and selection glue of one mounted editor, from
 * `useEditorSurface`. The shared editor calls the methods; the leaves of the
 * same platform read `internal` and `text` (opaque to everything else).
 */
export interface EditorSurface {
  /** Give the editor the keyboard. */
  focus(): void;
  /** Set the type of the selected elements, as the keyboard does. */
  applyStyle(styleId: string): boolean;
  /** Select `anchor..head` and bring it into view, without taking the focus. */
  reveal(anchor: PlainPos, head: PlainPos): void;
  /** Put the caret at `pos`, focused and in view (a caret asked for from outside). */
  placeCaret(pos: PlainPos): void;
  /** The model is about to redraw the text: hold on to the selection across it. */
  keepSelection(): void;
  /** The React key of an element's block (it changes when the block must be rebuilt). */
  blockKey(elementId: string): string;
  /** The platform owns this element's text right now (IME composition): do not redraw it. */
  frozen(elementId: string): boolean;
  /** A caret to place in this element's own input, once; null otherwise. */
  caretOf(elementId: string): BlockCaret | null;
  /** For `EditorText` and `EditorBlock`: stable for the life of the editor. */
  readonly text: unknown;
  /** For `EditorDesk` and `EditorPage`. */
  readonly internal: unknown;
  /** For the overlays: where things are. */
  readonly measure: SurfaceMeasure;
}

/** The scrolling desk around the page. */
export interface EditorDeskProps {
  surface: EditorSurface;
  className?: string;
  /** `data-testid` on the web, `testID` on React Native. */
  testID?: string;
  children?: ReactNode;
}

/** The page: the column the script is typed in. */
export interface EditorPageProps {
  surface: EditorSurface;
  className?: string;
  /** Width of the text column, in inches. */
  widthIn: number;
  pxPerIn: number;
  readOnly: boolean;
  spellCheck: boolean;
  /** The document's language (BCP 47). */
  lang?: string;
  children?: ReactNode;
}

/** `data-*` attributes of a block: `elId` is written `data-el-id`; null and undefined are left out. */
export type BlockData = Record<string, string | number | null | undefined>;

/** The box of one script element: its margins, and on the web its font. */
export interface EditorBlockProps {
  className?: string;
  /** The element, when the block is one (React Native measures its box under this id). */
  id?: string;
  /** From `EditorSurface.text`. */
  events?: unknown;
  /** Web only: the `data-*` attributes of the block (the e2e tests and the stylesheet read them). */
  data?: BlockData;
  /** How the element is set. Without it (the stand-in block of an empty document) the box is plain. */
  look?: BlockLook;
  pxPerIn: number;
  /** The revision set's own colour (data), for the bar beside a revised element. */
  revisionColor?: string | null;
  /** Web only: the block's `spellcheck` attribute. */
  spellCheck?: boolean;
  children?: ReactNode;
}

/** One run of an element's text. */
export interface EditorRun {
  text: string;
  look?: RunLook;
  /** The run is excluded from spelling. */
  noSpell?: boolean;
  lang?: string;
}

/**
 * The editable text of one element. Web: its runs as `span`s inside the
 * block (the block itself is part of the page's `contenteditable`). React
 * Native: a `TextInput` holding the plain text in the block's base style
 * (inline marks are applied through commands and seen in the page view).
 */
export interface EditorTextProps {
  /** From `EditorSurface.text`. */
  events: unknown;
  /** The element, or null for the stand-in input of an empty document. */
  id: string | null;
  plain: string;
  runs: readonly EditorRun[];
  look?: BlockLook;
  pxPerIn: number;
  readOnly: boolean;
  /** React Native only: classes of the input (its ink and placeholder). The web's text takes the page's ink. */
  className?: string;
  /** React Native only: the input's own placeholder (the web draws it from the block's `data-placeholder`). */
  placeholder?: string;
  /** React Native only: spelling for this input (the web sets it on the block). */
  spellCheck?: boolean;
  /** React Native only: struck through and dimmed (the web's stylesheet does it from the block's class). */
  omitted?: boolean;
  /** React Native only: `EditorSurface.caretOf`. */
  caret?: BlockCaret | null;
}

/** A run of static text set like an element (the continued mark after a cue on React Native). */
export interface EditorLabelProps {
  look: BlockLook;
  pxPerIn: number;
  className?: string;
  children?: ReactNode;
}
