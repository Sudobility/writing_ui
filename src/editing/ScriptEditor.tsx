import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  elementRevisionMarks,
  type DocumentModel,
} from '@sudobility/writing_core';
import { UI_PLATFORM } from '@sudobility/ui';
import { Box, Text, cn } from '@sudobility/ui/components';
import { useTexts } from '../host';
import {
  DEFAULT_PX_PER_IN,
  blockLook,
  pageGeometry,
  runLook,
} from '../layout/geometry';
import {
  EditorBlock,
  EditorDesk,
  EditorLabel,
  EditorPage,
  EditorText,
  useEditorSurface,
} from '../platform/EditorSurface';
import type { BlockCaret } from '../platform/EditorSurface.types';
import {
  CommentMarkers,
  CueList,
  RemoteCarets,
  ThumbnailMarkers,
  TypeBubble,
} from './EditorOverlays';
import type {
  PlainPos,
  RemoteCursorInfo,
  ScriptEditorHost,
} from './editor-host';
import {
  continuedCues,
  openCommentCounts,
  sceneNumberLabels,
} from './editor-marks';
import { getSelectionStore } from './selection-store';
import { defaultSpellingPolicy, type SpellingPolicy } from './spelling';

/** A right-margin thumbnail for an element (e.g. a scene's storyboard). */
export interface SceneThumbnail {
  src: string;
  alt?: string;
}

/**
 * The script editor: one component for the web and React Native. Only the
 * editable text surface and its caret are platform leaves
 * (`platform/EditorSurface`: a controlled `contenteditable` on the web, one
 * text input per element on React Native), and how the overlays' geometry
 * is measured (`SurfaceMeasure`). The overlays (collaborators' carets, the
 * comment and thumbnail markers, the list of character names, the type
 * hint) are shared and take the same props on both platforms. A prop marked
 * "React Native only" is accepted on both and has nothing to do on the web.
 */
export interface ScriptEditorProps {
  host: ScriptEditorHost;
  readOnly?: boolean;
  /** Native spelling suggestions, without automatic correction. Default on. */
  spellCheck?: boolean;
  spellingPolicy?: SpellingPolicy;
  /** Classes for the editor's outer box (it fills its parent by default). */
  className?: string;
  /** Shown in an empty document. Default: the `editor.placeholder` text. */
  placeholder?: string;
  /**
   * The type of the line at the caret, shown in a bubble on an empty line and
   * after the type is changed. Default on.
   */
  typeHint?: boolean;
  /**
   * Put the caret here (and focus the editor, scrolled into view) when this
   * prop is set or changes: used when switching in from the page view.
   */
  initialCaret?: PlainPos | null;
  /**
   * Pressing a right-margin comment marker calls this with the commented
   * element's id (the app opens the thread).
   */
  onOpenComments?: (elementId: string) => void;
  /**
   * Right-margin thumbnail markers, keyed by element id (e.g. a scene
   * heading's id), drawn outside the editable page.
   */
  sceneThumbnails?: ReadonlyMap<string, SceneThumbnail>;
  /** A thumbnail marker was pressed. */
  onOpenSceneThumbnail?: (elementId: string) => void;
  /**
   * Inches to density-independent pixels, for zoom. Default 96. React Native
   * only: the web editor is laid out in CSS inches and zooms with the page.
   */
  pxPerIn?: number;
}

// The web's looks are the `wui-*` classes of styles/editor.css: the desk,
// the paper and its ink are theme variables there, and what a class cannot
// state (generated content, `::selection`, the caret) lives there too. React
// Native takes the same theme tokens as classes.
const WEB = UI_PLATFORM === 'web';
const DESK = WEB ? 'wui-editor' : 'flex flex-1 flex-col';
const PAGE = WEB ? 'wui-page' : undefined;
/** The ink of the text and of its placeholder (the web's text takes the page's ink). */
const INK = 'text-foreground placeholder:text-muted-foreground';
/** An element that carries an open comment is tinted. */
const NOTED = 'bg-warning/10';

interface ScriptElementProps {
  model: DocumentModel;
  id: string;
  /** `(textVersion, attrsVersion, template epoch, revision display)`: the element is drawn again only when this changes. */
  vkey: string;
  linesPerInch: number;
  pxPerIn: number;
  readOnly: boolean;
  /** The platform owns the element's text (IME composition): leave it alone. */
  frozen: boolean;
  placeholder?: string;
  /** Auto scene number shown in the left gutter when scene numbering is on (heading elements only). */
  sceneNum: string | null;
  /** The continued mark shown after this cue ("(CONT'D)"), when the same character speaks again; shown, not stored. */
  contd: string | null;
  /** This element (or scene heading) carries at least one open comment. */
  hasNote: boolean;
  spellCheck: boolean;
  spellingPolicy: SpellingPolicy;
  caret: BlockCaret | null;
  /** `EditorSurface.text`. */
  events: unknown;
}

/** One script element: its box, its text, and the marks around it. */
const ScriptElement = memo(
  function ScriptElement({
    model,
    id,
    linesPerInch,
    pxPerIn,
    readOnly,
    placeholder,
    sceneNum,
    contd,
    hasNote,
    spellCheck,
    spellingPolicy,
    caret,
    events,
  }: ScriptElementProps) {
    const view = model.element(id as never);
    if (!view) return null;
    const rs = model.resolveStyle(view.id);
    const look = blockLook(rs, linesPerInch);
    const plain = view.text.plain;
    const empty = plain.length === 0;
    const omitted = view.omit !== null || view.sceneOmit !== null;
    // Revision bar: the colour of the highest set marking this element, when revision display is on.
    const revState = model.revisionState();
    let revColor: string | null = null;
    let revSet: string | null = null;
    if (revState.display !== 'none') {
      let best = -1;
      for (const m of elementRevisionMarks(view)) {
        const at = revState.sets.findIndex(x => x.id === m.setId);
        if (at > best) best = at;
      }
      if (best >= 0) {
        revSet = String(revState.sets[best]!.id);
        revColor = revState.sets[best]!.textColor;
      }
    }
    const checkSpelling = spellCheck && spellingPolicy.script(rs.role);

    const text = (
      <EditorText
        events={events}
        id={id}
        plain={plain}
        runs={view.text.runs.map(run => ({
          text: run.text,
          look: runLook(run.attrs as Record<string, unknown>),
          noSpell: run.attrs.nospell === true,
          lang: typeof run.attrs.lang === 'string' ? run.attrs.lang : undefined,
        }))}
        look={look}
        pxPerIn={pxPerIn}
        readOnly={readOnly}
        className={INK}
        placeholder={empty ? placeholder : undefined}
        spellCheck={checkSpelling}
        omitted={omitted}
        caret={caret}
      />
    );

    if (WEB)
      // The block is part of the page's `contenteditable`, so it holds its text and nothing else: the scene
      // number, the continued mark, the badges and the placeholder are generated content the stylesheet draws
      // from these attributes.
      return (
        <EditorBlock
          className={cn(
            'wui-el',
            `wui-role-${rs.role}`,
            `wui-style-${String(view.style).replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            rs.hiddenInScript && 'wui-hidden',
            !rs.printable && 'wui-nonprinting',
            omitted && 'wui-omitted',
            hasNote && 'wui-has-note',
            hasNote && NOTED
          )}
          data={{
            elId: id,
            style: view.style,
            role: rs.role,
            sceneNum: sceneNum || null,
            contd: contd && !empty ? ` ${contd}` : null,
            omittedHeading: omitted && rs.role === 'sceneHeading' ? '' : null,
            dual: view.dual ? view.dual.side : null,
            placeholder: placeholder && empty ? placeholder : null,
            empty: placeholder && empty ? '' : null,
            revSet,
          }}
          look={look}
          pxPerIn={pxPerIn}
          revisionColor={revColor}
          spellCheck={checkSpelling}
        >
          {text}
        </EditorBlock>
      );

    return (
      <EditorBlock
        className={cn('flex-row', hasNote && NOTED)}
        id={id}
        events={events}
        look={look}
        pxPerIn={pxPerIn}
        revisionColor={revColor}
      >
        {sceneNum ? (
          <Box className='w-[44px] pr-[6px]'>
            <Text bare className='text-right text-[10px] text-muted-foreground'>
              {sceneNum}
            </Text>
          </Box>
        ) : null}
        <Box className='flex-1'>
          {text}
          {contd && !empty ? (
            <EditorLabel
              look={look}
              pxPerIn={pxPerIn}
              className='text-foreground opacity-70'
            >
              {' '}
              {contd}
            </EditorLabel>
          ) : null}
        </Box>
      </EditorBlock>
    );
  },
  (a, b) => {
    if (a.frozen && b.frozen && a.id === b.id) return true;
    return (
      a.id === b.id &&
      a.model === b.model &&
      a.vkey === b.vkey &&
      a.linesPerInch === b.linesPerInch &&
      a.pxPerIn === b.pxPerIn &&
      a.readOnly === b.readOnly &&
      a.frozen === b.frozen &&
      a.placeholder === b.placeholder &&
      a.sceneNum === b.sceneNum &&
      a.contd === b.contd &&
      a.hasNote === b.hasNote &&
      a.spellCheck === b.spellCheck &&
      a.spellingPolicy === b.spellingPolicy &&
      a.caret === b.caret &&
      a.events === b.events
    );
  }
);

/**
 * Speed-view script editor. The document model is the single source of
 * truth: every gesture becomes a `writing_core` command
 * (`input-commands.ts`), the editor is drawn again from the read model, and
 * the surface puts the caret back.
 */
export function ScriptEditor({
  host,
  readOnly = false,
  className,
  placeholder: placeholderProp,
  initialCaret = null,
  spellCheck = true,
  spellingPolicy = defaultSpellingPolicy,
  typeHint = true,
  onOpenComments,
  sceneThumbnails,
  onOpenSceneThumbnail,
  pxPerIn = DEFAULT_PX_PER_IN,
}: ScriptEditorProps) {
  const texts = useTexts();
  const placeholder = placeholderProp ?? texts.editor.placeholder;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const epoch = useRef(0);
  const hostRef = useRef(host);
  hostRef.current = host;
  const [cursors, setCursors] = useState<ReadonlyMap<number, RemoteCursorInfo>>(
    host.remoteCursors
  );
  const [typeFlash, setTypeFlash] = useState<{
    elementId: string;
    n: number;
  } | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const surface = useEditorSurface({
    host,
    readOnly,
    typeChanged: elementId =>
      setTypeFlash(f => ({ elementId, n: (f?.n ?? 0) + 1 })),
  });
  const surfaceRef = useRef(surface);
  surfaceRef.current = surface;

  // Model changes (local and remote edits, undo/redo from elsewhere): draw again from the read model.
  useEffect(() => {
    setCursors(host.remoteCursors);
    const unsub = host.subscribe(batch => {
      if (!batch || batch.changes.some(c => c.kind === 'template'))
        epoch.current++;
      surfaceRef.current.keepSelection();
      setCursors(hostRef.current.remoteCursors);
      bump();
    });
    const unsubPresence = host.on?.('presence', c => setCursors(new Map(c)));
    return () => {
      unsub();
      unsubPresence?.();
    };
  }, [host]);

  // A caret requested from outside (switching in from the page view).
  useLayoutEffect(() => {
    if (initialCaret) surfaceRef.current.placeCaret(initialCaret);
  }, [initialCaret]);

  // What siblings (a style picker, a find/replace toolbar) may ask of the mounted editor.
  useEffect(() => {
    const store = getSelectionStore(host);
    store.focusEditor = () => surfaceRef.current.focus();
    store.applyStyle = styleId => surfaceRef.current.applyStyle(styleId);
    store.reveal = (anchor, head) => surfaceRef.current.reveal(anchor, head);
    return () => {
      store.focusEditor = null;
      store.applyStyle = null;
      store.reveal = null;
    };
  }, [host]);

  const model = host.model;
  const geo = pageGeometry(model);
  const elements = model.elements();
  // Auto scene numbers for the left gutter, "(CONT'D)" after a cue, and the open comments per element (the
  // tint and the right-margin markers).
  const sceneNums = sceneNumberLabels(model);
  const contd = continuedCues(model);
  const contdText = model.template().continueds.cont;
  const commentCounts = useMemo(
    () => openCommentCounts(model, elements),
    [model, elements]
  );
  const only = elements.length === 1;
  const revState = model.revisionState();
  const revKey = `${revState.display}:${revState.sets.length}`;

  return (
    <EditorDesk
      surface={surface}
      // The web keeps the caller's classes as they are; React Native merges them over its own.
      className={
        WEB ? [DESK, className].filter(Boolean).join(' ') : cn(DESK, className)
      }
      testID='script-editor'
    >
      <EditorPage
        surface={surface}
        className={PAGE}
        widthIn={geo.textWidthIn}
        pxPerIn={pxPerIn}
        readOnly={readOnly}
        spellCheck={spellCheck && !readOnly}
        lang={model.meta().language}
      >
        {elements.length === 0 ? (
          // Empty document: a stand-in block that creates the first element on the first keystroke.
          <EditorBlock
            className={WEB ? 'wui-el wui-role-action' : undefined}
            data={{ placeholder, empty: '', emptyDocument: '' }}
            pxPerIn={pxPerIn}
          >
            <EditorText
              events={surface.text}
              id={null}
              plain=''
              runs={[]}
              pxPerIn={pxPerIn}
              readOnly={readOnly}
              className={INK}
              placeholder={placeholder}
            />
          </EditorBlock>
        ) : (
          elements.map(v => {
            const id = String(v.id);
            return (
              <ScriptElement
                key={surface.blockKey(id)}
                model={model}
                id={id}
                vkey={`${model.textVersion(v.id)}.${model.attrsVersion(v.id)}.${epoch.current}.${revKey}`}
                linesPerInch={geo.linesPerInch}
                pxPerIn={pxPerIn}
                readOnly={readOnly}
                frozen={surface.frozen(id)}
                spellCheck={spellCheck && !readOnly}
                spellingPolicy={spellingPolicy}
                sceneNum={sceneNums.get(id) ?? null}
                contd={contd.has(id) ? contdText : null}
                hasNote={commentCounts.has(id)}
                caret={surface.caretOf(id)}
                events={surface.text}
                {...(only ? { placeholder } : {})}
              />
            );
          })
        )}
      </EditorPage>
      <RemoteCarets measure={surface.measure} model={model} cursors={cursors} />
      <CommentMarkers
        measure={surface.measure}
        counts={commentCounts}
        onOpen={onOpenComments}
      />
      {sceneThumbnails && sceneThumbnails.size > 0 ? (
        <ThumbnailMarkers
          measure={surface.measure}
          thumbnails={sceneThumbnails}
          onOpen={onOpenSceneThumbnail}
        />
      ) : null}
      <CueList
        measure={surface.measure}
        host={host}
        model={model}
        readOnly={readOnly}
        onOpenChange={setListOpen}
      />
      {typeHint && !listOpen ? (
        <TypeBubble
          measure={surface.measure}
          host={host}
          model={model}
          flash={typeFlash}
          readOnly={readOnly}
        />
      ) : null}
    </EditorDesk>
  );
}
