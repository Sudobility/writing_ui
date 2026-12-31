import type { DocDecoration, DocLine, DocPage } from '@sudobility/writing_core';
import { memo, useCallback, useRef } from 'react';
import { UI_PLATFORM } from '@sudobility/ui';
import {
  Box,
  ScrollArea,
  Text,
  cn,
  type DataAttributes,
  type DynamicStyle,
} from '@sudobility/ui/components';
import type { ScriptEditorHost } from '../editing/editor-host';
import { useTexts } from '../host';
import { fill } from '../texts';
import {
  DEFAULT_PX_PER_IN,
  emuToIn,
  faceFamilies,
  lineBox,
  pageRuns,
  type FontFamilies,
  type LineBox,
  type PageRun,
} from './geometry';
import { useLayout, type UseLayoutResult } from './useLayout';

/**
 * The read-only page view: the layout engine's pages drawn as sheets of the
 * theme's paper, every line at the engine's x/y. One component for the web
 * and React Native: the desk, the sheets, the revision band and every
 * positioned line are the contract's `Box` and `Text` (sized in CSS inches
 * on the web, in density-independent pixels on React Native).
 */
export interface PageViewProps {
  host: ScriptEditorHost;
  /** Classes for the view's outer box (it fills its parent by default). */
  className?: string;
  /**
   * A line was pressed: the element it belongs to and the best-guess offset
   * (UTF-16, plain text) in it.
   */
  onRequestEdit?(elementId: string, offset: number): void;
  /**
   * An already-running layout (so the app can share one with its page
   * counter). Omit it and the view runs its own.
   */
  layout?: UseLayoutResult;
  /**
   * Inches to density-independent pixels, for zoom. Default 96. React Native
   * only: the web view is laid out in CSS inches and zooms with the page.
   */
  pxPerIn?: number;
}

// The web's looks are the `wui-*` classes of styles/editor.css (the desk,
// the paper and its ink are theme variables there: a printed sheet overrides
// them, which a class could not); React Native takes the same theme tokens
// as classes.
const WEB = UI_PLATFORM === 'web';
const DESK = WEB ? 'wui-pageview' : 'flex flex-1 flex-col';
/** React Native: the sheet's paper, its gap to the next and its shadow (the web's are in the stylesheet). */
const NATIVE_PAPER = 'mb-4 overflow-hidden bg-card shadow';
const PAPER = WEB ? 'wui-sheet' : NATIVE_PAPER;
const TITLE_PAPER = WEB ? 'wui-sheet wui-sheet-title' : NATIVE_PAPER;
/** The sheet's ink: inherited from the sheet on the web, a class on each run on React Native. */
const INK = WEB ? undefined : 'text-card-foreground';
const NOTE = cn(
  WEB ? 'wui-pageview-note' : 'p-[16px] text-sm',
  'text-muted-foreground'
);
const web = (classes: string) => (WEB ? classes : undefined);

/** A length of the page: CSS inches on the web, density-independent pixels on React Native. */
const len = (inches: number, pxPerIn: number) =>
  WEB ? `${inches}in` : inches * pxPerIn;
/** A font size: CSS pixels on the web (96 to the inch, so 12 pt is 16 px), points × zoom on React Native. */
const fontPx = (sizeIn: number, pxPerIn: number) =>
  sizeIn * (WEB ? DEFAULT_PX_PER_IN : pxPerIn);

/** A run's place and font: all of it data (the layout engine's), so a style and not a class. */
function runStyle(run: PageRun, pxPerIn: number): DynamicStyle {
  const underline = run.underline !== 'none';
  const family = WEB ? run.family.css : run.family.native;
  return {
    position: 'absolute',
    left: len(run.leftIn, pxPerIn),
    // The web's line box sets the line height; React Native pins the run to the top of its line.
    ...(WEB ? {} : { top: 0 }),
    ...(family ? { fontFamily: family } : {}),
    fontSize: fontPx(run.sizeIn, pxPerIn),
    fontWeight: run.bold ? 'bold' : 'normal',
    fontStyle: run.italic ? 'italic' : 'normal',
    ...(underline || run.strike
      ? {
          textDecorationLine:
            underline && run.strike
              ? 'underline line-through'
              : underline
                ? 'underline'
                : 'line-through',
        }
      : {}),
    ...(run.underline === 'dotted' || run.underline === 'double'
      ? { textDecorationStyle: run.underline }
      : {}),
    ...(run.color ? { color: run.color } : {}),
    ...(run.background ? { backgroundColor: run.background } : {}),
  };
}

/** A revision mark in the margin of a line, in the revision set's own colour (data). */
interface PageMark {
  text: string;
  leftIn: number;
  color: string;
  setId: string;
  /** The font of the line's first run. Web only: React Native draws the mark in its default face. */
  family?: FontFamilies;
  sizeIn?: number;
}

/**
 * One positioned line of a sheet: its runs, each at its own x, and its
 * revision mark. With `onPress` the line can be pressed: it reports where,
 * in pixels from its left edge, and how many of those pixels make an inch
 * on screen now (its drawn width over its width in inches). Without it the
 * line takes no pointer.
 */
function PageLine({
  className,
  data,
  box,
  runs,
  pxPerIn,
  color,
  mark,
  onPress,
}: {
  /** Web: the line's `wui-*` classes (its look is in the stylesheet). */
  className?: string;
  /** Web: `data-*` attributes (the e2e suite reads them). */
  data?: DataAttributes;
  box: LineBox;
  runs: readonly PageRun[];
  pxPerIn: number;
  /** A colour of the line's own (data). Web only: React Native has never drawn it. */
  color?: string;
  mark?: PageMark;
  onPress?(px: number, pxPerIn: number): void;
}) {
  return (
    <Box
      className={
        WEB ? className : cn('absolute', !onPress && 'pointer-events-none')
      }
      data={data}
      dynamicStyle={{
        left: len(box.leftIn, pxPerIn),
        top: len(box.topIn, pxPerIn),
        width: len(box.widthIn, pxPerIn),
        height: len(box.heightIn, pxPerIn),
        ...(WEB
          ? { lineHeight: `${box.heightIn}in`, ...(color ? { color } : {}) }
          : {}),
      }}
      onPressAt={
        onPress
          ? at => onPress(at.x, at.width > 0 ? at.width / box.widthIn : pxPerIn)
          : undefined
      }
    >
      {runs.map((r, i) => (
        <Text
          key={i}
          bare
          as='span'
          className={INK}
          // React Native: a run never wraps. The web's runs are positioned spans.
          numberOfLines={WEB ? undefined : 1}
          dynamicStyle={runStyle(r, pxPerIn)}
        >
          {r.text}
        </Text>
      ))}
      {mark ? (
        <Text
          bare
          as='span'
          className={web('wui-rev-mark')}
          testID='rev-mark'
          data={{ 'rev-set': mark.setId }}
          dynamicStyle={{
            // The web's stylesheet positions the mark.
            ...(WEB ? {} : { position: 'absolute' }),
            left: len(mark.leftIn, pxPerIn),
            color: mark.color,
            ...(WEB && mark.family && mark.sizeIn !== undefined
              ? {
                  fontFamily: mark.family.css,
                  fontSize: fontPx(mark.sizeIn, pxPerIn),
                }
              : {}),
          }}
        >
          {mark.text}
        </Text>
      ) : null}
    </Box>
  );
}

type RequestEdit = (elementId: string, offset: number) => void;

/** The offset in a line's element that a press `px` pixels from the line's left edge points at. */
function offsetAt(line: DocLine, px: number, pxPerIn: number): number {
  const chars = line.runs.reduce((n, r) => n + r.text.length, 0);
  const last = line.runs[line.runs.length - 1];
  const extentIn = last ? emuToIn(last.x + last.width - line.x) : 0;
  // Screen pixels per character: the drawn extent of the line's text over its character count.
  const perChar = chars > 0 ? (extentIn * pxPerIn) / chars : 0;
  const col = perChar > 0 ? Math.round(px / perChar) : 0;
  return (
    line.sourceStart +
    Math.max(0, Math.min(line.sourceEnd - line.sourceStart, col))
  );
}

/** A line of the script: pressing it asks to edit its element there. */
const TextLine = memo(function TextLine({
  line,
  pxPerIn,
  requestEdit,
}: {
  line: DocLine;
  pxPerIn: number;
  requestEdit: RequestEdit;
}) {
  const box = lineBox(line);
  const chars = line.runs.reduce((n, r) => n + r.text.length, 0);
  const last = line.runs[line.runs.length - 1];
  const first = line.runs[0];
  const mark = line.revisionMark;
  return (
    <PageLine
      className={web('wui-pl')}
      data={{
        'el-id': line.elementId,
        'dual-side': line.dualSide ?? undefined,
        column: line.column || undefined,
        line: line.lineIndexInElement,
        start: line.sourceStart,
        end: line.sourceEnd,
        chars,
        'extent-in': emuToIn(last ? last.x + last.width - line.x : 0),
        'box-in': box.widthIn,
      }}
      box={box}
      runs={pageRuns(line.runs, line.x)}
      pxPerIn={pxPerIn}
      mark={
        mark
          ? {
              text: mark.text,
              leftIn: emuToIn(mark.x - line.x),
              color: mark.color,
              setId: mark.setId,
              ...(first
                ? {
                    family: faceFamilies(first.faceId),
                    sizeIn: emuToIn(first.sizeEmu),
                  }
                : {}),
            }
          : undefined
      }
      onPress={(px, scale) =>
        requestEdit(line.elementId, offsetAt(line, px, scale))
      }
    />
  );
});

/**
 * A line nobody edits here: a generated one (`(MORE)`, a synthesized
 * `NAME (CONT'D)` cue, a scene's CONTINUED) or a title-page line (the title
 * page is edited in its own panel). Drawn like a line, never pressed.
 */
const StaticLine = memo(function StaticLine({
  line,
  title,
  pxPerIn,
}: {
  line: DocLine;
  title: boolean;
  pxPerIn: number;
}) {
  return (
    <PageLine
      className={web(title ? 'wui-tl' : `wui-gl wui-gl-${line.kind}`)}
      data={
        title
          ? { 'field-el': line.elementId }
          : {
              kind: line.kind,
              'gen-el': line.elementId,
              'dual-side': line.dualSide ?? undefined,
              column: line.column || undefined,
            }
      }
      box={lineBox(line)}
      runs={pageRuns(line.runs, line.x)}
      pxPerIn={pxPerIn}
    />
  );
});

/** A header, footer, page number, scene number or revision label. */
const Deco = memo(function Deco({
  d,
  pxPerIn,
}: {
  d: DocDecoration;
  pxPerIn: number;
}) {
  return (
    <PageLine
      className={web(`wui-deco wui-deco-${d.kind}`)}
      data={{ deco: d.kind, slot: d.slot, text: d.text }}
      box={lineBox(d)}
      runs={pageRuns(d.runs, d.x)}
      pxPerIn={pxPerIn}
      color={d.color || undefined}
    />
  );
});

const Sheet = memo(function Sheet({
  page,
  width,
  height,
  pxPerIn,
  requestEdit,
}: {
  page: DocPage;
  width: number;
  height: number;
  pxPerIn: number;
  requestEdit: RequestEdit;
}) {
  const title = page.kind === 'title';
  return (
    // One sheet of paper, at its real size.
    <Box
      as='section'
      className={title ? TITLE_PAPER : PAPER}
      testID={title ? 'title-page' : undefined}
      data={{
        page: title ? 'title' : page.number,
        'rev-set': page.revisionSetId || undefined,
        'rev-label': page.revisionLabel || undefined,
      }}
      dynamicStyle={
        WEB
          ? { width: `${emuToIn(width)}in`, height: `${emuToIn(height)}in` }
          : {
              width: emuToIn(width) * pxPerIn,
              height: emuToIn(height) * pxPerIn,
            }
      }
    >
      {page.pageColor ? (
        // The band of a revised page, in the revision set's own colour (data).
        <Box
          className={
            WEB ? 'wui-rev-band' : 'absolute bottom-0 left-0 top-0 w-1.5'
          }
          testID='rev-band'
          dynamicStyle={{ backgroundColor: page.pageColor }}
        >
          {null}
        </Box>
      ) : null}
      {page.decorations.map((d, i) => (
        <Deco
          key={`${d.kind}:${d.slot}:${d.elementId ?? ''}:${i}`}
          d={d}
          pxPerIn={pxPerIn}
        />
      ))}
      {page.lines.map((l, i) =>
        title || l.kind !== 'text' ? (
          <StaticLine
            key={`${l.kind}:${l.elementId}:${l.lineIndexInElement}:${i}`}
            line={l}
            title={title}
            pxPerIn={pxPerIn}
          />
        ) : (
          <TextLine
            key={`${l.elementId}:${l.lineIndexInElement}:${i}`}
            line={l}
            pxPerIn={pxPerIn}
            requestEdit={requestEdit}
          />
        )
      )}
    </Box>
  );
});

/** Read-only paginated view: the layout engine's pages drawn as sheets, every line at the engine's x/y. */
export function PageView({
  host,
  className,
  onRequestEdit,
  layout,
  pxPerIn = DEFAULT_PX_PER_IN,
}: PageViewProps) {
  const texts = useTexts();
  const own = useLayout(host, { enabled: !layout });
  const { layout: doc, status, error } = layout ?? own;

  // One callback for every line, so a new `onRequestEdit` does not redraw the sheets.
  const onRequestEditRef = useRef(onRequestEdit);
  onRequestEditRef.current = onRequestEdit;
  const requestEdit = useCallback<RequestEdit>(
    (elementId, offset) => onRequestEditRef.current?.(elementId, offset),
    []
  );

  const sheet = (page: DocPage, key: string | number) => (
    <Sheet
      key={key}
      page={page}
      width={doc!.pageSize.width}
      height={doc!.pageSize.height}
      pxPerIn={pxPerIn}
      requestEdit={requestEdit}
    />
  );

  const content = (
    <>
      {!doc && status !== 'error' ? (
        <Text bare as='p' className={NOTE}>
          {texts.editor.layingOut}
        </Text>
      ) : null}
      {status === 'error' ? (
        <Text bare as='p' className={NOTE}>
          {error
            ? fill(texts.editor.layoutErrorDetail, { message: error.message })
            : texts.editor.layoutError}
        </Text>
      ) : null}
      {doc?.titlePages.map(p => sheet(p, `title-${p.index}`))}
      {doc?.pages.map(p => sheet(p, p.index))}
    </>
  );

  // The scrolling desk the sheets lie on.
  return WEB ? (
    <Box
      // The web keeps the caller's classes as they are.
      className={[DESK, className].filter(Boolean).join(' ')}
      testID='page-view'
      data={{
        status,
        'page-count': doc?.pages.length ?? 0,
        'title-page': doc && doc.titlePages.length > 0 ? 'true' : 'false',
      }}
    >
      {content}
    </Box>
  ) : (
    // React Native merges the caller's classes over its own.
    <ScrollArea className={cn(DESK, 'bg-muted', className)} testID='page-view'>
      <Box className='items-center py-4'>{content}</Box>
    </ScrollArea>
  );
}
