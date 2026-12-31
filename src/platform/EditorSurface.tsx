import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from 'react';
import type { EditorCursor, PlainPos } from '../editing/editor-host';
import { getSelectionStore } from '../editing/selection-store';
import type { BlockLook, RunLook } from '../layout/geometry';
import { dataAttributes } from './dom-data';
import {
  caretRect,
  findBlock,
  readDomSelection,
  writeDomSelection,
} from './dom-positions';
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
import { createInputController } from './input';
import { webSurface, type WebSurface } from './web-surface';

// The web side of the editable surface: every element is a block inside one
// controlled `contenteditable`. `beforeinput` is cancelled and turned into a
// `writing_core` command, and the DOM is re-rendered from the read model.
// The caret is restored after every render from `pendingSel`.

const CURSOR_THROTTLE_MS = 100;

function scrollToBlock(page: HTMLElement, elementId: string): void {
  const block = Array.from(
    page.querySelectorAll<HTMLElement>('[data-el-id]')
  ).find(el => el.dataset.elId === elementId);
  block?.scrollIntoView?.({ block: 'center' });
}

export function useEditorSurface(options: EditorSurfaceOptions): EditorSurface {
  const { host } = options;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [domEpoch, resetDom] = useReducer((n: number) => n + 1, 0);
  const [tick, bumpTick] = useReducer((n: number) => n + 1, 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [nodes, setNodes] = useState<{
    container: HTMLElement | null;
    page: HTMLElement | null;
  }>({ container: null, page: null });

  const pendingSel = useRef<
    { anchor: PlainPos; head: PlainPos } | null | undefined
  >(undefined);
  const nonces = useRef(new Map<string, number>());
  const composingId = useRef<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const completion = useRef<CueCompletion | null>(null);

  const controller = useMemo(
    () =>
      createInputController({
        host: () => optionsRef.current.host,
        root: () => pageRef.current,
        readOnly: () => optionsRef.current.readOnly,
        setCaret: (anchor, head) => {
          pendingSel.current = anchor ? { anchor, head: head ?? anchor } : null;
          bump();
        },
        remount: id => {
          nonces.current.set(id, (nonces.current.get(id) ?? 0) + 1);
          bump();
        },
        resetDom,
        setComposing: id => {
          composingId.current = id;
        },
        typeChanged: elementId => optionsRef.current.typeChanged?.(elementId),
        completion: () => completion.current,
      }),
    []
  );

  // Caret survival: after React commits, put the DOM selection back where the model says it is.
  useLayoutEffect(() => {
    const page = pageRef.current;
    const want = pendingSel.current;
    pendingSel.current = undefined;
    if (!page || !want) return;
    writeDomSelection(page, want.anchor, want.head);
    getSelectionStore(optionsRef.current.host).set(want);
  });

  // Native listeners: React's onBeforeInput is not the DOM `beforeinput` event.
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const onBI = (e: Event) => controller.onBeforeInput(e as InputEvent);
    const onInput = (e: Event) => controller.onInput(e as InputEvent);
    const onKD = (e: Event) => controller.onKeyDown(e as KeyboardEvent);
    const onCS = () => controller.onCompositionStart();
    const onCE = (e: Event) =>
      controller.onCompositionEnd(e as CompositionEvent);
    const onCopy = (e: Event) => controller.onCopy(e as ClipboardEvent);
    const onCut = (e: Event) => controller.onCut(e as ClipboardEvent);
    const onPaste = (e: Event) => controller.onPaste(e as ClipboardEvent);
    page.addEventListener('copy', onCopy);
    page.addEventListener('cut', onCut);
    page.addEventListener('paste', onPaste);
    page.addEventListener('beforeinput', onBI);
    page.addEventListener('input', onInput);
    page.addEventListener('keydown', onKD);
    page.addEventListener('compositionstart', onCS);
    page.addEventListener('compositionend', onCE);
    return () => {
      page.removeEventListener('copy', onCopy);
      page.removeEventListener('cut', onCut);
      page.removeEventListener('paste', onPaste);
      page.removeEventListener('beforeinput', onBI);
      page.removeEventListener('input', onInput);
      page.removeEventListener('keydown', onKD);
      page.removeEventListener('compositionstart', onCS);
      page.removeEventListener('compositionend', onCE);
    };
  }, [controller, nodes.page]);

  // Publish the local selection (throttled) and tell the undo manager when the caret changes element.
  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const doc = page.ownerDocument;
    const store = getSelectionStore(optionsRef.current.host);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last: EditorCursor | null = null;
    let lastTime = 0;
    const flush = () => {
      timer = null;
      lastTime = Date.now();
      optionsRef.current.host.setLocalCursor(last);
    };
    const onSel = () => {
      const sel = readDomSelection(page);
      if (!sel) return;
      store.set(sel);
      optionsRef.current.host.noteCaret?.(sel.head.elementId);
      last = sel;
      const wait = CURSOR_THROTTLE_MS - (Date.now() - lastTime);
      if (wait <= 0) flush();
      else if (!timer) timer = setTimeout(flush, wait);
    };
    doc.addEventListener('selectionchange', onSel);
    return () => {
      doc.removeEventListener('selectionchange', onSel);
      if (timer) clearTimeout(timer);
    };
  }, [host, nodes.page]);

  // Layout changes move what is measured from the DOM (remote carets, gutters, bubbles).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onGeo = () => bumpTick();
    container.addEventListener('scroll', onGeo, { passive: true });
    window.addEventListener('resize', onGeo);
    const ro =
      typeof ResizeObserver === 'function' ? new ResizeObserver(onGeo) : null;
    if (ro && pageRef.current) ro.observe(pageRef.current);
    return () => {
      container.removeEventListener('scroll', onGeo);
      window.removeEventListener('resize', onGeo);
      ro?.disconnect();
    };
  }, []);

  // The overlays that depend on the keyboard (the type hint, the list of names) follow the page's focus.
  const [, bumpFocus] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const page = nodes.page;
    if (!page) return;
    page.addEventListener('focus', bumpFocus);
    page.addEventListener('blur', bumpFocus);
    return () => {
      page.removeEventListener('focus', bumpFocus);
      page.removeEventListener('blur', bumpFocus);
    };
  }, [nodes.page]);

  const setContainer = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
    setNodes(n => (n.container === el ? n : { ...n, container: el }));
  }, []);
  const setPage = useCallback((el: HTMLDivElement | null) => {
    pageRef.current = el;
    setNodes(n => (n.page === el ? n : { ...n, page: el }));
  }, []);

  const api = useMemo(
    () => ({
      focus: () => pageRef.current?.focus(),
      // The toolbar has the focus when it calls this, so the editor's DOM selection may be gone: use the last known one.
      applyStyle: (styleId: string) =>
        controller.applyStyle(
          styleId,
          getSelectionStore(optionsRef.current.host).get()
        ),
      // Without focusing the editor, so a find/replace toolbar keeps the keyboard.
      reveal: (anchor: PlainPos, head: PlainPos) => {
        const page = pageRef.current;
        if (!page) return;
        writeDomSelection(page, anchor, head);
        getSelectionStore(optionsRef.current.host).set({ anchor, head });
        scrollToBlock(page, head.elementId);
      },
      placeCaret: (pos: PlainPos) => {
        const page = pageRef.current;
        if (!page) return;
        page.focus({ preventScroll: true });
        writeDomSelection(page, pos, pos);
        getSelectionStore(optionsRef.current.host).set({
          anchor: pos,
          head: pos,
        });
        scrollToBlock(page, pos.elementId);
      },
      // Keep the DOM selection across a model re-render (a local edit overrides this via setCaret).
      keepSelection: () => {
        const page = pageRef.current;
        if (
          pendingSel.current === undefined &&
          page &&
          page.ownerDocument.activeElement === page
        ) {
          const sel = readDomSelection(page);
          if (sel) pendingSel.current = sel;
        }
      },
      blockKey: (id: string) => `${id}:${nonces.current.get(id) ?? 0}`,
      frozen: (id: string) => composingId.current === id,
      caretOf: () => null,
      text: null,
      completeCue: (name: string) => controller.completeCue(name, false),
    }),
    [controller]
  );

  // The measurement leaf of the web: DOM rects, relative to the scrolled content of the desk.
  const rects = useMemo(() => {
    const local = (rect: DOMRect): Rect | null => {
      const container = containerRef.current;
      if (!container) return null;
      const c = container.getBoundingClientRect();
      return {
        x: rect.left - c.left + container.scrollLeft,
        y: rect.top - c.top + container.scrollTop,
        width: rect.width,
        height: rect.height,
      };
    };
    return {
      blockRect: (elementId: string) => {
        const page = pageRef.current;
        const block = page ? findBlock(page, elementId) : null;
        return block ? local(block.getBoundingClientRect()) : null;
      },
      caretRect: (pos: PlainPos) => {
        const page = pageRef.current;
        const rect = page ? caretRect(page, pos) : null;
        return rect ? local(rect) : null;
      },
    };
  }, []);
  const { completeCue, ...methods } = api;
  const measure: SurfaceMeasure = {
    ...rects,
    stamp: `${tick}:${nodes.container ? 1 : 0}${nodes.page ? 1 : 0}`,
    focused:
      !!nodes.page && nodes.page.ownerDocument.activeElement === nodes.page,
    completion,
    completeCue,
  };
  const internal: WebSurface = {
    container: nodes.container,
    page: nodes.page,
    setContainer,
    setPage,
    domEpoch,
  };
  return { ...methods, internal, measure };
}

export const EditorDesk: ComponentType<EditorDeskProps> = ({
  surface,
  className,
  testID,
  children,
}) => (
  <div
    ref={webSurface(surface).setContainer}
    className={className}
    data-testid={testID}
  >
    {children}
  </div>
);

export const EditorPage: ComponentType<EditorPageProps> = ({
  surface,
  className,
  widthIn,
  readOnly,
  spellCheck,
  lang,
  children,
}) => {
  const web = webSurface(surface);
  return (
    <div
      key={web.domEpoch}
      ref={web.setPage}
      className={className}
      role='textbox'
      aria-multiline='true'
      aria-readonly={readOnly}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      spellCheck={spellCheck}
      autoCorrect='off'
      lang={lang}
      style={{ width: `${widthIn}in` }}
    >
      {children}
    </div>
  );
};

/** One element's look as CSS: template geometry in real inches. */
function blockCss(look: BlockLook): CSSProperties {
  const decorations: string[] = [];
  if (look.underline) decorations.push('underline');
  if (look.strike) decorations.push('line-through');
  return {
    marginLeft: `${look.marginLeftIn}in`,
    marginRight: `${look.marginRightIn}in`,
    marginTop: `${look.marginTopIn}in`,
    textIndent: `${look.textIndentIn}in`,
    textAlign: look.align,
    lineHeight: `${look.lineHeightIn}in`,
    fontFamily: look.family.css,
    fontSize: `${look.sizePt}pt`,
    fontWeight: look.bold ? 700 : 400,
    fontStyle: look.italic ? 'italic' : 'normal',
    textDecoration: decorations.length ? decorations.join(' ') : undefined,
    textTransform: look.allCaps ? 'uppercase' : undefined,
    fontVariantCaps: look.smallCaps ? 'small-caps' : undefined,
    color: look.color,
    direction: look.direction,
  };
}

/** Inline style for one run's marks. */
function runCss(look: RunLook | undefined): CSSProperties | undefined {
  if (!look) return undefined;
  const s: CSSProperties = {};
  if (look.bold) s.fontWeight = 700;
  if (look.italic) s.fontStyle = 'italic';
  const deco: string[] = [];
  if (look.underline) deco.push('underline');
  if (look.strike) deco.push('line-through');
  if (deco.length) s.textDecoration = deco.join(' ');
  if (look.smallCaps) s.fontVariantCaps = 'small-caps';
  if (look.shift) {
    s.verticalAlign = look.shift;
    s.fontSize = '0.75em';
  }
  if (look.color) s.color = look.color;
  if (look.highlight) s.backgroundColor = look.highlight;
  // The anchor of a range note: tinted so the commented text is visible.
  if (look.noted) s.backgroundColor = 'hsl(var(--warning) / 0.28)';
  return s;
}

export const EditorBlock: ComponentType<EditorBlockProps> = ({
  className,
  data,
  look,
  revisionColor,
  spellCheck,
  children,
}) => (
  <div
    className={className}
    {...dataAttributes(data)}
    spellCheck={spellCheck}
    style={
      look
        ? revisionColor
          ? {
              ...blockCss(look),
              ['--wui-rev-color' as string]: revisionColor,
            }
          : blockCss(look)
        : undefined
    }
  >
    {children}
  </div>
);

export const EditorText: ComponentType<EditorTextProps> = ({ plain, runs }) => (
  <>
    {runs.map((run, i) => (
      <span
        key={i}
        style={runCss(run.look)}
        spellCheck={run.noSpell ? false : undefined}
        lang={run.lang}
      >
        {run.text}
      </span>
    ))}
    {/* An empty block (and one ending in a soft return) needs a <br> or the browser gives it no line box for the caret. */}
    {plain.length === 0 || plain.endsWith('\n') ? (
      <br key='sentinel' data-sentinel='' />
    ) : null}
  </>
);

export const EditorLabel: ComponentType<EditorLabelProps> = ({
  look,
  className,
  children,
}) => (
  <span
    className={className}
    style={{
      fontFamily: look.family.css,
      fontSize: `${look.sizePt}pt`,
      fontWeight: look.bold ? 700 : 400,
      fontStyle: look.italic ? 'italic' : 'normal',
    }}
  >
    {children}
  </span>
);
