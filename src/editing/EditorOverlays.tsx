import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { DocumentModel } from '@sudobility/writing_core';
import { UI_PLATFORM } from '@sudobility/ui';
import { Box, Image, Pressable, Text } from '@sudobility/ui/components';
import { useTexts } from '../host';
import type { SurfaceMeasure } from '../platform/EditorSurface.types';
import { plural } from '../texts';
import { knownCueNames, matchCueNames } from './cue-names';
import type {
  EditorCursor,
  PlainPos,
  RemoteCursorInfo,
  ScriptEditorHost,
} from './editor-host';
import { useEditorSelection } from './selection-store';

/**
 * What the editor draws over its page: the carets of collaborators, the
 * right-margin markers, the list of character names and the bubble with the
 * type of the line at the caret. Each is written once and positions itself
 * from plain geometry (`SurfaceMeasure`: an element's box, a caret's box, in
 * pixels from the top left of the desk's scrolled content); how that
 * geometry is measured is the platform's (`platform/EditorSurface`).
 *
 * - Web: the pieces keep their `wui-*` classes (styles/editor.css) inside a
 *   `wui-overlay` layer.
 * - React Native: the same pieces with the theme's classes, laid straight
 *   into the scrolled content (a covering layer would take the touches of
 *   the inputs under it).
 */

const WEB = UI_PLATFORM === 'web';
/** The height of a caret whose line has no measured height. */
const CARET_HEIGHT = 16;

/** The layer the overlays of one kind sit in. */
function Layer({
  testID,
  hidden,
  children,
}: {
  testID?: string;
  /** Not for assistive technology (decoration that repeats what the document says). */
  hidden?: boolean;
  children: ReactNode;
}) {
  if (!WEB) return <>{children}</>;
  return (
    <Box className='wui-overlay' testID={testID} aria-hidden={hidden}>
      {children}
    </Box>
  );
}

/** Keeps the previous value while the next one is the same data. */
const same = <T,>(prev: T, next: T): T =>
  JSON.stringify(prev) === JSON.stringify(next) ? prev : next;

function parseCursor(raw: unknown): EditorCursor | null {
  const c = raw as Partial<EditorCursor> | null;
  const ok = (p: unknown): p is PlainPos =>
    !!p &&
    typeof (p as PlainPos).elementId === 'string' &&
    Number.isFinite((p as PlainPos).offset);
  if (!c || !ok(c.head)) return null;
  return { anchor: ok(c.anchor) ? c.anchor : c.head, head: c.head };
}

// ---- Remote carets ----

export interface RemoteCaretsProps {
  measure: SurfaceMeasure;
  model: DocumentModel;
  cursors: ReadonlyMap<number, RemoteCursorInfo>;
}

interface PlacedCaret {
  clientId: number;
  name: string;
  color: string | null;
  left: number;
  top: number;
  height: number;
}

/** Coloured carets with name labels, one per collaborator. */
export function RemoteCarets({ measure, model, cursors }: RemoteCaretsProps) {
  const texts = useTexts();
  const [placed, setPlaced] = useState<PlacedCaret[]>([]);
  const { caretRect, stamp } = measure;

  useLayoutEffect(() => {
    const out: PlacedCaret[] = [];
    for (const info of cursors.values()) {
      const cur = parseCursor(info.cursor);
      if (!cur || !model.element(cur.head.elementId as never)) continue;
      const rect = caretRect(cur.head);
      if (!rect) continue;
      out.push({
        clientId: info.clientId,
        name: info.user?.name ?? texts.editor.guest,
        color: info.user?.color ?? null,
        left: rect.x,
        top: rect.y,
        height: rect.height || CARET_HEIGHT,
      });
    }
    setPlaced(prev => same(prev, out));
  }, [caretRect, stamp, model, cursors, texts]);

  if (!WEB && placed.length === 0) return null;
  return (
    <Layer hidden>
      {placed.map(p => {
        // A collaborator's own colour is data; one without a colour gets the theme's.
        const color = p.color ?? 'hsl(var(--primary))';
        return WEB ? (
          <Box
            key={p.clientId}
            className='wui-remote-caret'
            data={{ 'remote-cursor': p.clientId }}
            dynamicStyle={{
              left: p.left,
              top: p.top,
              height: p.height,
              backgroundColor: color,
            }}
          >
            <Text
              bare
              as='span'
              className='wui-remote-label'
              dynamicStyle={{ backgroundColor: color }}
            >
              {p.name}
            </Text>
          </Box>
        ) : (
          // The caret is the box's left edge; the label sits above its top.
          <Box
            key={p.clientId}
            testID='remote-caret'
            className={
              p.color
                ? 'absolute border-l-2'
                : 'absolute border-l-2 border-primary'
            }
            dynamicStyle={{
              left: p.left,
              top: p.top,
              height: p.height,
              ...(p.color ? { borderColor: p.color } : {}),
            }}
          >
            <Text
              bare
              className={
                p.color
                  ? '-mt-4 self-start rounded-sm px-1 text-[10px] font-semibold text-primary-foreground'
                  : '-mt-4 self-start rounded-sm bg-primary px-1 text-[10px] font-semibold text-primary-foreground'
              }
              numberOfLines={1}
              dynamicStyle={p.color ? { backgroundColor: p.color } : undefined}
            >
              {p.name}
            </Text>
          </Box>
        );
      })}
    </Layer>
  );
}

// ---- Right-margin markers ----

/**
 * The tops of the elements in `ids`, as they are laid out now: measured
 * again when the geometry moves and when `source` (the data the markers are
 * drawn from, which follows the document) changes.
 */
function useTops(
  measure: SurfaceMeasure,
  ids: readonly string[],
  source: unknown
) {
  const [tops, setTops] = useState<Record<string, number>>({});
  const { blockRect, stamp } = measure;
  const key = ids.join('\n');
  useLayoutEffect(() => {
    const out: Record<string, number> = {};
    for (const id of key ? key.split('\n') : []) {
      const rect = blockRect(id);
      if (rect) out[id] = rect.y;
    }
    setTops(prev => same(prev, out));
  }, [blockRect, stamp, key, source]);
  return tops;
}

export interface CommentMarkersProps {
  measure: SurfaceMeasure;
  /** elementId → number of open comments on it. */
  counts: ReadonlyMap<string, number>;
  onOpen?: (elementId: string) => void;
}

/**
 * One small badge per element that carries open comments, at the element's
 * top on the editor's right edge. Pressing it asks the app to open that
 * thread (the thread itself is the app's).
 */
export function CommentMarkers({
  measure,
  counts,
  onOpen,
}: CommentMarkersProps) {
  const texts = useTexts();
  const ids = useMemo(() => [...counts.keys()], [counts]);
  const tops = useTops(measure, ids, counts);
  const placed = ids.filter(id => tops[id] !== undefined);
  if (placed.length === 0) return null;
  return (
    <Layer testID='comments-gutter'>
      {placed.map(id => {
        const count = counts.get(id) ?? 0;
        const label = plural(
          count,
          texts.editor.commentsOne,
          texts.editor.commentsOther
        );
        return (
          <Pressable
            key={id}
            className={
              WEB
                ? 'wui-comment-marker'
                : 'absolute right-1 h-[18px] min-w-[18px] items-center justify-center rounded-full border border-warning/60 bg-card px-1'
            }
            testID={WEB ? undefined : 'comment-marker'}
            data={{ 'el-id': id }}
            title={label}
            aria-label={WEB ? undefined : label}
            dynamicStyle={{ top: tops[id] }}
            onClick={() => onOpen?.(id)}
          >
            {WEB ? (
              count
            ) : (
              <Text className='text-[10px] font-semibold text-warning'>
                {count}
              </Text>
            )}
          </Pressable>
        );
      })}
    </Layer>
  );
}

export interface ThumbnailMarkersProps {
  measure: SurfaceMeasure;
  /** elementId → the thumbnail to show for it. */
  thumbnails: ReadonlyMap<string, { src: string; alt?: string }>;
  onOpen?: (elementId: string) => void;
}

/**
 * One small image per element the app wants to flag (a scene that has a
 * storyboard), at the element's top on the editor's right edge, outside the
 * page. The app supplies the image and what a press opens.
 */
export function ThumbnailMarkers({
  measure,
  thumbnails,
  onOpen,
}: ThumbnailMarkersProps) {
  const texts = useTexts();
  const ids = useMemo(() => [...thumbnails.keys()], [thumbnails]);
  const tops = useTops(measure, ids, thumbnails);
  const placed = ids.filter(id => tops[id] !== undefined);
  if (placed.length === 0) return null;
  return (
    <Layer testID='scene-thumbnail-gutter'>
      {placed.map(id => {
        const thumb = thumbnails.get(id)!;
        return (
          <Pressable
            key={id}
            className={
              WEB
                ? 'wui-storyboard-marker'
                : 'absolute right-1 h-10 w-14 overflow-hidden rounded border border-border bg-card'
            }
            testID={WEB ? undefined : 'storyboard-marker'}
            data={{ 'el-id': id }}
            title={texts.editor.viewStoryboard}
            aria-label={texts.editor.viewStoryboard}
            dynamicStyle={{ top: tops[id] }}
            onClick={() => onOpen?.(id)}
          >
            <Image
              src={thumb.src}
              alt={thumb.alt ?? ''}
              className='h-full w-full'
              objectFit='cover'
              showLoader={false}
            />
          </Pressable>
        );
      })}
    </Layer>
  );
}

// ---- The list of character names ----

export interface CueListProps {
  measure: SurfaceMeasure;
  host: ScriptEditorHost;
  model: DocumentModel;
  readOnly: boolean;
  onOpenChange?(open: boolean): void;
}

/**
 * Character names as a cue is typed: on a Character line, the known
 * characters that match what has been typed, under the line. A press takes a
 * name; with a keyboard the arrows move, Enter takes the highlighted name
 * and goes on to the next line, Escape closes the list (the input glue hands
 * those keys to `measure.completion`). The first match is highlighted,
 * except when what was typed already is a known name (then Enter simply goes
 * on). The list is not part of the document.
 */
export function CueList({
  measure,
  host,
  model,
  readOnly,
  onOpenChange,
}: CueListProps) {
  const selection = useEditorSelection(host);
  const texts = useTexts();
  const [index, setIndex] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(
    null
  );
  const { caretRect, stamp, completion, completeCue, focused } = measure;

  const head =
    selection &&
    selection.anchor.elementId === selection.head.elementId &&
    selection.anchor.offset === selection.head.offset
      ? selection.head
      : null;
  const view = head ? model.element(head.elementId as never) : undefined;
  const isCue = !!view && view.role === 'character' && !readOnly;
  const text = isCue ? view!.text.plain : '';
  // Only while typing the name: the caret is at the end of what has been typed.
  const typed = isCue && head!.offset === text.length ? text : '';
  const stampOfCue = `${head?.elementId ?? ''}:${typed}`;
  const version = view ? model.textVersion(view.id) : 0;
  const count = model.elementCount();

  const matches = useMemo(
    () =>
      typed.trim()
        ? matchCueNames(
            knownCueNames(model, head?.elementId),
            typed,
            model.meta().language
          )
        : { names: [], exact: false },
    [model, typed, head?.elementId, version, count]
  );
  const open = matches.names.length > 0 && closedFor !== stampOfCue && focused;

  useEffect(
    () => setIndex(matches.exact ? -1 : 0),
    [stampOfCue, matches.exact]
  );
  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);

  completion.current = open
    ? {
        move: d =>
          setIndex(
            i =>
              (i + d + matches.names.length + (i < 0 && d < 0 ? 1 : 0)) %
              matches.names.length
          ),
        current: () => matches.names[index] ?? null,
        close: () => setClosedFor(stampOfCue),
      }
    : null;
  useEffect(() => () => void (completion.current = null), [completion]);

  const cueId = head?.elementId;
  useLayoutEffect(() => {
    if (!open || !cueId) return setPlace(null);
    // Under the start of the line, whatever has been typed.
    const rect = caretRect({ elementId: cueId, offset: 0 });
    if (!rect) return setPlace(null);
    const next = {
      left: Math.round(rect.x),
      top: Math.round(rect.y + (rect.height || CARET_HEIGHT)),
    };
    setPlace(p => (p && p.left === next.left && p.top === next.top ? p : next));
  }, [open, caretRect, cueId, stamp, stampOfCue]);

  if (!open || !place) return null;
  return (
    <Layer>
      <Box
        className={
          WEB
            ? 'wui-cue-complete'
            : 'absolute mt-1 min-w-[160px] rounded-md border border-border bg-popover p-1'
        }
        role='listbox'
        aria-label={texts.editor.characters}
        testID='cue-complete'
        dynamicStyle={{ left: place.left, top: place.top }}
      >
        {matches.names.map((name, i) => {
          const active = i === index;
          return (
            <Pressable
              key={name}
              role='option'
              aria-selected={active}
              testID='cue-option'
              className={
                WEB
                  ? active
                    ? 'wui-cue-option wui-cue-option-active'
                    : 'wui-cue-option'
                  : active
                    ? 'rounded bg-primary px-2 py-1'
                    : 'rounded px-2 py-1'
              }
              // The editor keeps its focus and its caret while a name is pressed.
              keepFocus
              // The pointer moves the highlighted name (where there is one: the web, a desktop).
              onHoverChange={over => {
                if (over) setIndex(i);
              }}
              onClick={() => completeCue(name)}
            >
              {WEB ? (
                name
              ) : (
                <Text
                  className={
                    active
                      ? 'text-xs text-primary-foreground'
                      : 'text-xs text-popover-foreground'
                  }
                >
                  {name}
                </Text>
              )}
            </Pressable>
          );
        })}
      </Box>
    </Layer>
  );
}

// ---- The type of the line at the caret ----

/** How long the type stays on screen after it was changed on a line that has text. */
const FLASH_MS = 1600;

export interface TypeBubbleProps {
  measure: SurfaceMeasure;
  host: ScriptEditorHost;
  model: DocumentModel;
  /** The element whose type was just changed, and a counter so the same element can flash again. */
  flash: { elementId: string; n: number } | null;
  readOnly: boolean;
}

/**
 * The type of the line the caret is on (Scene Heading, Character, Dialogue,
 * ...) in a small bubble at the caret. Shown where the writer cannot tell
 * the type from the text: on an EMPTY line (a new line after Enter, a new
 * document), and for a moment after the type was changed from the keyboard
 * (`flash`). It never takes input or focus, and is not part of the document.
 */
export function TypeBubble({
  measure,
  host,
  model,
  flash,
  readOnly,
}: TypeBubbleProps) {
  const selection = useEditorSelection(host);
  const texts = useTexts();
  const [flashing, setFlashing] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{
    left: number;
    top: number;
    name: string;
  } | null>(null);
  const { caretRect, stamp, focused } = measure;

  useEffect(() => {
    if (!flash) return;
    setFlashing(flash.elementId);
    const t = setTimeout(() => setFlashing(null), FLASH_MS);
    return () => clearTimeout(t);
  }, [flash]);

  useLayoutEffect(() => {
    const none = () => setPlaced(p => (p === null ? p : null));
    if (readOnly || !focused || !selection) return none();
    const { anchor, head } = selection;
    if (anchor.elementId !== head.elementId || anchor.offset !== head.offset)
      return none();
    const view = model.element(head.elementId as never);
    if (!view) return none();
    if (view.text.plain.length > 0 && flashing !== head.elementId)
      return none();
    const name = model.template().styles.find(s => s.id === view.style)?.name;
    const rect = caretRect(head);
    if (!name || !rect) return none();
    const next = {
      name,
      left: Math.round(rect.x),
      top: Math.round(rect.y + (rect.height || CARET_HEIGHT)),
    };
    setPlaced(p =>
      p && p.name === next.name && p.left === next.left && p.top === next.top
        ? p
        : next
    );
  }, [caretRect, stamp, model, selection, flashing, focused, readOnly, flash]);

  if (!placed) return null;
  return (
    <Layer hidden>
      <Box
        className={
          WEB
            ? 'wui-type-hint'
            : 'absolute mt-1 flex-row items-center gap-1.5 rounded bg-foreground px-2 py-0.5'
        }
        testID='type-hint'
        data={{ type: placed.name }}
        dynamicStyle={{ left: placed.left, top: placed.top }}
      >
        <Text
          bare
          as='span'
          className={
            WEB
              ? 'wui-type-hint-name'
              : 'text-[11px] font-semibold text-background'
          }
        >
          {placed.name}
        </Text>
        <Text
          bare
          as='span'
          className={
            WEB ? 'wui-type-hint-key' : 'text-[11px] text-background opacity-70'
          }
        >
          {texts.editor.tabToChange}
        </Text>
      </Box>
    </Layer>
  );
}
