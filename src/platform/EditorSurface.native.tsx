import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentRef,
  type ComponentType,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  type LayoutChangeEvent,
  type TextInput as NativeTextInput,
  type TextStyle as RNTextStyle,
  type ViewStyle,
} from 'react-native';
import { Box } from '@sudobility/ui/components';
import type { EditorCursor, PlainPos } from '../editing/editor-host';
import {
  createCommandController,
  type InputSelection,
} from '../editing/input-commands';
import { getSelectionStore } from '../editing/selection-store';
import { textChange } from '../editing/text-change';
import { caretBox, type BlockLook } from '../layout/geometry';
import {
  ClassedText as Text,
  ClassedTextInput as TextInput,
  ClassedView as View,
} from './classed.native';
import type {
  CueCompletion,
  EditorBlockProps,
  EditorDeskProps,
  EditorLabelProps,
  EditorPageProps,
  EditorSurface,
  EditorSurfaceOptions,
  EditorTextProps,
  Rect,
  SurfaceMeasure,
} from './EditorSurface.types';

// The React Native side of the editable surface: each element is a
// controlled `TextInput`. A text change is diffed against the model and
// turned into a `writing_core` command, Enter splits the element, Backspace
// at offset 0 joins it with the previous, Tab cycles its type. After each
// command the caret is restored by focusing the target input and setting its
// selection once.
//
// The measurement leaf (`SurfaceMeasure`, for the shared overlays): a
// `TextInput` reports a selection OFFSET, never where the caret is drawn. So
// - an element's box is its `onLayout` box (exact), offset by the page
//   column's own `onLayout` position in the scrolled content;
// - a caret is placed from the offset through the shared line layout
//   (`caretBox` in layout/geometry.ts): the text is wrapped at the
//   characters that fit the input's measured width, and the caret is put on
//   that line and column. Exact for Courier (fixed pitch) as long as the
//   native text view breaks lines where `wrapLines` does; it drifts when the
//   platform breaks differently (hyphens and other break opportunities,
//   iOS and Android differ), with a proportional face (an average character
//   width is assumed), with wide / combining characters, with a system font
//   scale that makes the real glyphs wider than the template's point size,
//   and it ignores right-to-left runs. The vertical position is the line
//   index times the template's line height, which React Native honours.
// The overlays are children of the scrolled content, so no scroll offset
// enters the geometry.

/** The mounted input, as the surface holds it to focus a block. */
type TextInputHandle = ComponentRef<typeof NativeTextInput>;
/** Built field by field, so writable (React Native's own style types are read-only). */
type TextStyle = { -readonly [K in keyof RNTextStyle]: RNTextStyle[K] };

type Caret = { id: string; start: number; end: number };

/** The id the stand-in input of an empty document reports its text under. */
const EMPTY_DOCUMENT = '__placeholder__';

/** What `EditorText` reads from `EditorSurface.text`. */
interface TextEvents {
  registerInput(id: string, node: TextInputHandle | null): void;
  onChangeText(id: string, text: string): void;
  onSelectionChange(id: string, sel: { start: number; end: number }): void;
  onKeyPress(id: string, key: string): void;
  onFocus(id: string): void;
  onBlur(id: string): void;
  /** How an element's text is set (read when its caret is placed). */
  noteLook(id: string, look: BlockLook, pxPerIn: number): void;
  /** The box of an element's block, in the page column. */
  onBlockLayout(id: string, box: Rect): void;
  /** The measured width of an element's input. */
  onTextLayout(id: string, width: number): void;
  dropBlock(id: string): void;
}

/** What `EditorPage` reads from `EditorSurface.internal`. */
interface NativeSurface {
  /** Where the page column is in the scrolled content. */
  onPageLayout(x: number, y: number): void;
}

const CURSOR_THROTTLE_MS = 100;

// Geometry only: colours are the theme classes the shared editor names.
const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingVertical: 12, alignSelf: 'center' },
  firstInput: { padding: 0, fontFamily: 'Courier Prime' },
  input: { padding: 0, margin: 0 },
  revision: { borderLeftWidth: 3, paddingLeft: 4 },
  omitted: { textDecorationLine: 'line-through', opacity: 0.6 },
});

export function useEditorSurface(options: EditorSurfaceOptions): EditorSurface {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // The current selection in model coordinates, in a ref so command handlers read the latest: onSelectionChange
  // and setCaret both update it, and the command controller reads it.
  const selRef = useRef<Caret | null>(null);
  const inputsRef = useRef(new Map<string, TextInputHandle>());
  const [caret, setCaret] = useState<Caret | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const completion = useRef<CueCompletion | null>(null);

  // What has been laid out: the page column, each element's block, each input's width and look.
  const geo = useRef({
    page: { x: 0, y: 0 },
    blocks: new Map<string, Rect>(),
    textWidths: new Map<string, number>(),
    looks: new Map<string, { look: BlockLook; pxPerIn: number }>(),
  });
  const [layoutStamp, bumpLayout] = useReducer((n: number) => n + 1, 0);
  const layoutPending = useRef(false);
  // Many blocks are laid out in one pass: the overlays measure again once.
  const moved = useCallback(() => {
    if (layoutPending.current) return;
    layoutPending.current = true;
    setTimeout(() => {
      layoutPending.current = false;
      bumpLayout();
    }, 0);
  }, []);

  // Publishes the local selection to collaborators (throttled), as the web does.
  const publish = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    last: EditorCursor | null;
    lastTime: number;
  }>({ timer: null, last: null, lastTime: 0 });
  const publishCursor = useCallback((cursor: EditorCursor) => {
    const p = publish.current;
    p.last = cursor;
    const flush = () => {
      p.timer = null;
      p.lastTime = Date.now();
      optionsRef.current.host.setLocalCursor(p.last);
    };
    const wait = CURSOR_THROTTLE_MS - (Date.now() - p.lastTime);
    if (wait <= 0) flush();
    else if (!p.timer) p.timer = setTimeout(flush, wait);
  }, []);
  useEffect(
    () => () => {
      const p = publish.current;
      if (p.timer) clearTimeout(p.timer);
    },
    []
  );

  const requestCaret = useCallback(
    (anchor: PlainPos | null, head?: PlainPos) => {
      if (!anchor) {
        selRef.current = null;
        setCaret(null);
        return;
      }
      const h = head ?? anchor;
      selRef.current = {
        id: anchor.elementId,
        start: anchor.offset,
        end: h.offset,
      };
      setCaret({ id: anchor.elementId, start: anchor.offset, end: h.offset });
      bump();
    },
    []
  );

  const controller = useMemo(
    () =>
      createCommandController({
        host: () => optionsRef.current.host,
        readOnly: () => optionsRef.current.readOnly,
        selection: (): InputSelection | null => {
          const s = selRef.current;
          return s
            ? {
                anchor: { elementId: s.id, offset: s.start },
                head: { elementId: s.id, offset: s.end },
              }
            : null;
        },
        setCaret: requestCaret,
        typeChanged: elementId => optionsRef.current.typeChanged?.(elementId),
      }),
    [requestCaret]
  );

  // Apply a requested caret once: focus the target block (its controlled `selection` prop places the caret this
  // render), then release control so the user can move freely again.
  useEffect(() => {
    if (!caret) return;
    inputsRef.current.get(caret.id)?.focus();
    const t = setTimeout(() => setCaret(null), 0);
    return () => clearTimeout(t);
  }, [caret]);

  const text = useMemo<TextEvents>(
    () => ({
      registerInput: (id, node) => {
        if (node) inputsRef.current.set(id, node);
        else inputsRef.current.delete(id);
      },
      onChangeText: (id, value) => {
        if (optionsRef.current.readOnly) return;
        const view = optionsRef.current.host.model.element(id as never);
        if (!view) {
          // Empty document: the stand-in input received the first keystrokes.
          if (value) controller.insertText(value);
          return;
        }
        const before = view.text.plain;
        if (value === before) return;
        const { start, end, inserted } = textChange(before, value);
        const from: PlainPos = { elementId: id, offset: start };
        const to: PlainPos = { elementId: id, offset: end };
        // A return from the soft keyboard arrives as an inserted newline: apply any text before it, then split.
        if (inserted.includes('\n')) {
          const textPart = inserted.slice(0, inserted.indexOf('\n'));
          if (textPart)
            controller.replaceRange(from, to, textPart, 'local-command');
          else selRef.current = { id, start, end };
          // With the list of character names open, return takes the highlighted name and goes on, as Enter does on the web.
          const name = completion.current?.current();
          if (name) controller.completeCue(name, true);
          else controller.enter();
          return;
        }
        controller.replaceRange(from, to, inserted);
      },
      onSelectionChange: (id, sel) => {
        selRef.current = { id, start: sel.start, end: sel.end };
        const store = getSelectionStore(optionsRef.current.host);
        const cursor = {
          anchor: { elementId: id, offset: sel.start },
          head: { elementId: id, offset: sel.end },
        };
        store.set(cursor);
        optionsRef.current.host.noteCaret?.(id);
        publishCursor(cursor);
      },
      onKeyPress: (id, key) => {
        if (optionsRef.current.readOnly) return;
        if (key === 'Backspace') {
          // Backspace at the very start of a block leaves its text unchanged (so onChangeText never fires): it joins
          // this block with the previous one. Every other backspace is an ordinary text change handled there.
          const s = selRef.current;
          if (s && s.id === id && s.start === 0 && s.end === 0)
            controller.deleteBackward('char');
          return;
        }
        // A hardware keyboard operates the open list of character names.
        const list = completion.current;
        if (list && (key === 'ArrowDown' || key === 'ArrowUp'))
          return list.move(key === 'ArrowDown' ? 1 : -1);
        if (list && key === 'Escape') return list.close();
        if (key === 'Tab') controller.tab('forward');
      },
      onFocus: id => {
        const s = selRef.current;
        if (!s || s.id !== id) selRef.current = { id, start: 0, end: 0 };
        setFocusedId(id);
      },
      onBlur: id => setFocusedId(cur => (cur === id ? null : cur)),
      noteLook: (id, look, pxPerIn) => {
        geo.current.looks.set(id, { look, pxPerIn });
      },
      onBlockLayout: (id, box) => {
        const was = geo.current.blocks.get(id);
        if (
          was &&
          was.x === box.x &&
          was.y === box.y &&
          was.width === box.width &&
          was.height === box.height
        )
          return;
        geo.current.blocks.set(id, box);
        moved();
      },
      onTextLayout: (id, width) => {
        if (geo.current.textWidths.get(id) === width) return;
        geo.current.textWidths.set(id, width);
        moved();
      },
      dropBlock: id => {
        geo.current.blocks.delete(id);
        geo.current.textWidths.delete(id);
        geo.current.looks.delete(id);
      },
    }),
    [controller, moved, publishCursor]
  );

  const internal = useMemo<NativeSurface>(
    () => ({
      onPageLayout: (x, y) => {
        const page = geo.current.page;
        if (page.x === x && page.y === y) return;
        geo.current.page = { x, y };
        moved();
      },
    }),
    [moved]
  );

  const rects = useMemo(() => {
    const blockRect = (elementId: string): Rect | null => {
      const { page, blocks } = geo.current;
      const block = blocks.get(elementId);
      return block
        ? { ...block, x: page.x + block.x, y: page.y + block.y }
        : null;
    };
    return {
      blockRect,
      caretRect: (pos: PlainPos): Rect | null => {
        const block = blockRect(pos.elementId);
        if (!block) return null;
        const set = geo.current.looks.get(pos.elementId);
        if (!set) return { ...block, width: 0 };
        const { look, pxPerIn } = set;
        const plain =
          optionsRef.current.host.model.element(pos.elementId as never)?.text
            .plain ?? '';
        // The input fills the block from its right edge (a scene number and a revision bar sit on its left); the
        // first-line indent is the input's left padding, so it moves every line.
        const inputWidth =
          geo.current.textWidths.get(pos.elementId) ?? block.width;
        const indent = look.textIndentIn * pxPerIn;
        const textWidth = Math.max(1, inputWidth - indent);
        const at = caretBox(look, plain, pos.offset, textWidth / pxPerIn);
        return {
          x: block.x + block.width - textWidth + at.leftIn * pxPerIn,
          y: block.y + at.topIn * pxPerIn,
          width: 0,
          height: at.heightIn * pxPerIn,
        };
      },
    };
  }, []);

  const api = useMemo(
    () => ({
      focus: () => {
        const s = selRef.current;
        if (s) inputsRef.current.get(s.id)?.focus();
      },
      applyStyle: (styleId: string) => controller.applyStyle(styleId),
      reveal: (anchor: PlainPos, head: PlainPos) => {
        requestCaret(anchor, head);
        getSelectionStore(optionsRef.current.host).set({ anchor, head });
      },
      placeCaret: (pos: PlainPos) => requestCaret(pos, pos),
      keepSelection: () => {},
      blockKey: (id: string) => id,
      frozen: () => false,
      text,
      internal,
    }),
    [controller, requestCaret, text, internal]
  );

  const measure: SurfaceMeasure = {
    ...rects,
    stamp: String(layoutStamp),
    focused: focusedId !== null,
    completion,
    // A press on a name: the cue becomes the name and the caret stays at its end.
    completeCue: name => controller.completeCue(name, false),
  };

  return {
    ...api,
    measure,
    caretOf: id =>
      caret && caret.id === id ? { start: caret.start, end: caret.end } : null,
  };
}

export const EditorDesk: ComponentType<EditorDeskProps> = ({
  className,
  testID,
  children,
}) => (
  <Box className={className}>
    <ScrollView
      testID={testID}
      style={styles.container}
      keyboardShouldPersistTaps='handled'
    >
      {children}
    </ScrollView>
  </Box>
);

const boxOf = (e: LayoutChangeEvent): Rect => {
  const { x, y, width, height } = e.nativeEvent.layout;
  return { x, y, width, height };
};

export const EditorPage: ComponentType<EditorPageProps> = ({
  surface,
  className,
  widthIn,
  pxPerIn,
  children,
}) => (
  <View
    className={className}
    style={[styles.content, { width: widthIn * pxPerIn }]}
    onLayout={e => {
      const { x, y } = boxOf(e);
      (surface.internal as NativeSurface).onPageLayout(x, y);
    }}
  >
    {children}
  </View>
);

/** The container (margins, spacing) of one block, in dp. The first-line indent is the input's. */
const blockLayout = (look: BlockLook, pxPerIn: number): ViewStyle => ({
  marginLeft: look.marginLeftIn * pxPerIn,
  marginRight: look.marginRightIn * pxPerIn,
  marginTop: look.marginTopIn * pxPerIn,
});

/** The text appearance (font, size, line height, decoration, transform) of one block, in dp. */
function blockText(look: BlockLook, pxPerIn: number): TextStyle {
  const style: TextStyle = {
    textAlign: look.align as TextStyle['textAlign'],
    lineHeight: look.lineHeightIn * pxPerIn,
    // 1 in = 72 pt: the point size goes to dp through the same scale as every other length.
    fontSize: (look.sizePt / 72) * pxPerIn,
    fontWeight: look.bold ? 'bold' : 'normal',
    fontStyle: look.italic ? 'italic' : 'normal',
    textDecorationLine:
      look.underline && look.strike
        ? 'underline line-through'
        : look.underline
          ? 'underline'
          : look.strike
            ? 'line-through'
            : 'none',
  };
  // Without a colour of its own the text takes the theme's ink (a class).
  if (look.color) style.color = look.color;
  if (look.family.native) style.fontFamily = look.family.native;
  if (look.allCaps) style.textTransform = 'uppercase';
  if (look.smallCaps) style.fontVariant = ['small-caps'];
  if (look.direction) style.writingDirection = look.direction;
  return style;
}

export const EditorBlock: ComponentType<EditorBlockProps> = ({
  className,
  id,
  events,
  look,
  pxPerIn,
  revisionColor,
  children,
}) => {
  const text = events as TextEvents | undefined;
  // A block that is gone is no longer measured.
  useEffect(() => {
    if (!id || !text) return;
    return () => text.dropBlock(id);
  }, [id, text]);
  return look ? (
    <View
      className={className}
      onLayout={id && text ? e => text.onBlockLayout(id, boxOf(e)) : undefined}
      style={[
        blockLayout(look, pxPerIn),
        revisionColor
          ? [styles.revision, { borderLeftColor: revisionColor }]
          : null,
      ]}
    >
      {children}
    </View>
  ) : (
    <>{children}</>
  );
};

export const EditorText: ComponentType<EditorTextProps> = ({
  events,
  id,
  plain,
  look,
  pxPerIn,
  readOnly,
  className,
  placeholder,
  spellCheck,
  omitted,
  caret,
}) => {
  const text = events as TextEvents;
  if (id === null || !look)
    // Empty document: a bare input that creates the first element on the first keystroke.
    return (
      <TextInput
        style={[styles.firstInput, { fontSize: (12 / 72) * pxPerIn }]}
        editable={!readOnly}
        multiline
        scrollEnabled={false}
        placeholder={placeholder}
        className={className}
        autoCapitalize='none'
        autoCorrect={false}
        onChangeText={t => text.onChangeText(EMPTY_DOCUMENT, t)}
      />
    );
  const indent = look.textIndentIn * pxPerIn;
  text.noteLook(id, look, pxPerIn);
  return (
    <TextInput
      ref={node => text.registerInput(id, node)}
      className={className}
      style={[
        styles.input,
        blockText(look, pxPerIn),
        // React Native text has no `text-indent`: the first-line indent is the input's left padding.
        indent ? { paddingLeft: indent } : null,
        omitted ? styles.omitted : null,
      ]}
      value={plain}
      selection={caret ?? undefined}
      editable={!readOnly}
      multiline
      scrollEnabled={false}
      placeholder={placeholder}
      spellCheck={spellCheck}
      autoCorrect={spellCheck}
      autoCapitalize='none'
      keyboardType='default'
      onChangeText={t => text.onChangeText(id, t)}
      onFocus={() => text.onFocus(id)}
      onBlur={() => text.onBlur(id)}
      onLayout={e => text.onTextLayout(id, e.nativeEvent.layout.width)}
      onSelectionChange={e =>
        text.onSelectionChange(id, e.nativeEvent.selection)
      }
      onKeyPress={e => text.onKeyPress(id, e.nativeEvent.key)}
    />
  );
};

export const EditorLabel: ComponentType<EditorLabelProps> = ({
  look,
  pxPerIn,
  className,
  children,
}) => (
  <Text className={className} style={blockText(look, pxPerIn)}>
    {children}
  </Text>
);
