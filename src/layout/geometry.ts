import {
  EMU_PER_INCH,
  type DocumentModel,
  type GlyphRun,
  type ResolvedStyle,
} from '@sudobility/writing_core';

// Page geometry and the look of script text, computed once for both
// platforms as plain data: lengths in inches, font sizes in points, font
// families as a pair of names. The platform leaves (src/platform) only turn
// the data into their own units: CSS `in` / `pt` on the web,
// density-independent pixels on React Native.

/** EMU (914 400 per inch) to inches. */
export const emuToIn = (emu: number): number => emu / EMU_PER_INCH;

/**
 * Density-independent pixels per inch. React Native has no physical unit,
 * so its leaves map inches to dp through this scale (96 keeps 12 pt at
 * 16 dp, as CSS does). The web lays out in CSS inches and ignores it.
 */
export const DEFAULT_PX_PER_IN = 96;

/** A blank line still needs something to press: no line is narrower than a quarter inch. */
export const MIN_LINE_WIDTH_EMU = EMU_PER_INCH / 4;

/**
 * A font family for both platforms: the CSS `font-family` list, and the one
 * family name React Native takes (it has no fallback list, and the app must
 * have linked the face; `undefined` is the platform's default face).
 */
export interface FontFamilies {
  css: string;
  native: string | undefined;
}

const MONO_FAMILIES = new Set(['courier-screenplay', 'courier-new', 'mono']);
const MONO: FontFamilies = {
  css: '"Courier Prime", "Courier New", Courier, monospace',
  native: 'Courier Prime',
};

/** The families of a template font family (`ResolvedStyle.font.family`). */
export function fontFamilies(family: string): FontFamilies {
  if (MONO_FAMILIES.has(family)) return MONO;
  if (
    family === 'times' ||
    family === 'serif' ||
    family === 'cambria' ||
    family === 'georgia'
  )
    return {
      css: `${family === 'times' ? '"Times New Roman"' : family === 'georgia' ? 'Georgia' : 'Cambria'}, "Times New Roman", serif`,
      native:
        family === 'georgia'
          ? 'Georgia'
          : family === 'cambria'
            ? 'Cambria'
            : 'Times New Roman',
    };
  if (family === 'arial' || family === 'sans')
    return { css: 'Arial, Helvetica, sans-serif', native: 'Helvetica' };
  if (family === 'calibri')
    return { css: 'Calibri, Carlito, sans-serif', native: 'Calibri' };
  return { css: 'inherit', native: undefined };
}

/**
 * The CSS `font-family` list for a template font family. A string mapping
 * only (no DOM): the web editor and the print stylesheet builder share it.
 */
export function cssFontFamily(family: string): string {
  return fontFamilies(family).css;
}

const FACES: Record<string, FontFamilies> = {
  'courier-prime': MONO,
  carlito: { css: 'Carlito, Calibri, sans-serif', native: 'Carlito' },
  caladea: { css: 'Caladea, Cambria, serif', native: 'Caladea' },
  gelasio: { css: 'Gelasio, Georgia, serif', native: 'Gelasio' },
};
const NO_FACE: FontFamilies = { css: 'inherit', native: undefined };

/** The families of a layout engine face (`GlyphRun.faceId` is `family:style`). */
export function faceFamilies(faceId: string): FontFamilies {
  return FACES[faceId.split(':')[0] ?? ''] ?? NO_FACE;
}

/**
 * The colour to draw text in, or `undefined` for the page's own ink. A
 * template's plain black is "no colour of its own": the text then takes the
 * ink of the surface it is on (the theme's, so it stays readable in dark
 * mode), while a colour the template or the writer chose is kept as it is.
 */
export function inkColor(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  const c = color.toLowerCase();
  return c === DEFAULT_INK || c === '#000' ? undefined : color;
}
/** What `writing_core` templates and the layout engine call plain black. */
const DEFAULT_INK = '#000000';

export interface PageGeometry {
  /** Text column width in inches (page width minus left and right margins). */
  textWidthIn: number;
  linesPerInch: number;
}

export function pageGeometry(model: DocumentModel): PageGeometry {
  const { page } = model.template();
  return {
    textWidthIn: emuToIn(page.width - page.margins.left - page.margins.right),
    linesPerInch: page.linesPerInch,
  };
}

/**
 * How one script element is set in the editor: the template's geometry in
 * real inches and its font (Courier at 12 pt is 10 characters per inch).
 */
export interface BlockLook {
  marginLeftIn: number;
  marginRightIn: number;
  marginTopIn: number;
  /** First-line indent. */
  textIndentIn: number;
  lineHeightIn: number;
  align: ResolvedStyle['align'];
  family: FontFamilies;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  allCaps: boolean;
  smallCaps: boolean;
  /** A colour of the style's own; `undefined` is the page's ink. */
  color: string | undefined;
  direction: 'ltr' | 'rtl' | undefined;
}

export function blockLook(rs: ResolvedStyle, linesPerInch: number): BlockLook {
  const lineIn = 1 / linesPerInch;
  return {
    marginLeftIn: emuToIn(rs.indentLeft),
    marginRightIn: emuToIn(rs.indentRight),
    marginTopIn: rs.spaceBefore * lineIn,
    textIndentIn: emuToIn(rs.indentFirstLine),
    lineHeightIn: rs.lineSpacing * lineIn,
    align: rs.align,
    family: fontFamilies(rs.font.family),
    sizePt: rs.font.size,
    bold: !!rs.font.bold,
    italic: !!rs.font.italic,
    underline: !!rs.font.underline,
    strike: !!rs.font.strike,
    allCaps: !!rs.allCaps,
    smallCaps: !!rs.font.smallCaps,
    color: inkColor(rs.font.color),
    direction:
      !rs.direction || rs.direction === 'auto'
        ? undefined
        : (rs.direction as 'ltr' | 'rtl'),
  };
}

/** The marks of one run of an element's text (`b`, `i`, `u`, `s`, `sc`, `va`, `fc`, `hl`, a note anchor). */
export interface RunLook {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  smallCaps?: true;
  shift?: 'super' | 'sub';
  /** The writer's text colour (data). */
  color?: string;
  /** The writer's highlight (data). */
  highlight?: string;
  /**
   * The run is the anchor of a range note (`n:<noteId>`) and has no
   * highlight of its own: it is tinted with the theme's warning colour.
   */
  noted?: true;
}

/** `undefined` for a run without marks. */
export function runLook(attrs: Record<string, unknown>): RunLook | undefined {
  const look: RunLook = {};
  if (attrs.b === true) look.bold = true;
  if (attrs.i === true) look.italic = true;
  if (attrs.u) look.underline = true;
  if (attrs.s === true) look.strike = true;
  if (attrs.sc === true) look.smallCaps = true;
  if (attrs.va === 'super' || attrs.va === 'sub') look.shift = attrs.va;
  if (typeof attrs.fc === 'string') look.color = attrs.fc;
  if (typeof attrs.hl === 'string') look.highlight = attrs.hl;
  else if (Object.keys(attrs).some(k => k.startsWith('n:'))) look.noted = true;
  return Object.keys(look).length ? look : undefined;
}

/** Where a laid out line (or decoration) sits on its sheet. */
export interface LineBox {
  leftIn: number;
  topIn: number;
  widthIn: number;
  heightIn: number;
}

export function lineBox(line: {
  x: number;
  y: number;
  width: number;
  pitch: number;
}): LineBox {
  return {
    leftIn: emuToIn(line.x),
    topIn: emuToIn(line.y),
    widthIn: emuToIn(Math.max(line.width, MIN_LINE_WIDTH_EMU)),
    heightIn: emuToIn(line.pitch),
  };
}

/** One run of a laid out line, positioned from the line's left edge. */
export interface PageRun {
  text: string;
  leftIn: number;
  /** Font size as a length (1 in = 72 pt). */
  sizeIn: number;
  family: FontFamilies;
  bold: boolean;
  italic: boolean;
  underline: 'none' | 'solid' | 'dotted' | 'double';
  strike: boolean;
  /** A colour of the run's own; `undefined` is the sheet's ink. */
  color: string | undefined;
  background: string | undefined;
}

export function pageRuns(runs: readonly GlyphRun[], lineX: number): PageRun[] {
  return runs.map(run => {
    const style = run.faceId.split(':')[1] ?? '';
    const underline = run.style.underline;
    return {
      text: run.text,
      leftIn: emuToIn(run.x - lineX),
      sizeIn: emuToIn(run.sizeEmu),
      family: faceFamilies(run.faceId),
      bold: /bold/.test(style) || !!run.synthBold,
      italic: /italic/.test(style) || !!run.synthItalic,
      underline:
        underline === 'none'
          ? 'none'
          : underline === 'dotted' || underline === 'double'
            ? underline
            : 'solid',
      strike: !!run.style.strike,
      color: inkColor(run.style.color),
      background: run.style.background || undefined,
    };
  });
}

// ---- Where a caret is inside an element's text ----
//
// The web reads a caret from the DOM. React Native cannot (a `TextInput`
// reports a selection offset, never a position), so the editor lays the
// text out here the way a text input does and places the caret from the
// offset. Exact for a fixed-pitch face whose text wraps at spaces; an
// estimate otherwise (see `caretBox`).

/** A fixed-pitch face is 0.6 em wide (Courier at 12 pt: 10 characters per inch). */
const FIXED_PITCH_EM = 0.6;
/** The average advance assumed for a proportional face. */
const PROPORTIONAL_EM = 0.5;

/** The template's face is fixed-pitch (every character as wide as the next). */
export const isFixedPitch = (look: Pick<BlockLook, 'family'>): boolean =>
  look.family === MONO;

/** The width of one character, in inches: exact for a fixed-pitch face, an average otherwise. */
export function charWidthIn(look: Pick<BlockLook, 'family' | 'sizePt'>) {
  return (
    (look.sizePt / 72) * (isFixedPitch(look) ? FIXED_PITCH_EM : PROPORTIONAL_EM)
  );
}

/** One visual line of wrapped text: `text.slice(start, end)`. */
export interface WrappedLine {
  start: number;
  end: number;
}

/**
 * Wraps `text` at `columns` characters a line, as a text input wraps a
 * fixed-pitch face: at the last space that fits (the space stays at the end
 * of its line, where it may hang past the edge), inside a word only when the
 * word alone is longer than a line, and at every newline. Always at least
 * one line.
 */
export function wrapLines(text: string, columns: number): WrappedLine[] {
  const max = Math.max(1, Math.floor(columns));
  const lines: WrappedLine[] = [];
  let hardStart = 0;
  for (;;) {
    const nl = text.indexOf('\n', hardStart);
    const hardEnd = nl < 0 ? text.length : nl;
    let pos = hardStart;
    while (hardEnd - pos > max) {
      // A space may sit one past the last column: it hangs.
      const space = text.lastIndexOf(' ', pos + max);
      const next = space > pos ? space + 1 : pos + max;
      lines.push({ start: pos, end: next });
      pos = next;
    }
    lines.push({ start: pos, end: hardEnd });
    if (nl < 0) return lines;
    hardStart = nl + 1;
  }
}

/** Where a caret sits in an element's text box: inches from the box's left and top. */
export interface CaretBox {
  leftIn: number;
  topIn: number;
  heightIn: number;
  /** The visual line (0 is the first) and the column in it. */
  line: number;
  column: number;
}

/**
 * The caret at `offset` of `text`, set with `look` in a box `widthIn` wide.
 * The text is wrapped by `wrapLines` at the characters that fit the width;
 * the caret is on the line that holds the offset (at a wrap: the start of
 * the next line), `column × character width` from where the line starts
 * (the left edge, or where centring / right alignment puts it).
 *
 * Accuracy: exact when the face is fixed-pitch and the real text view breaks
 * lines the same way. It drifts when the view breaks differently (other
 * break opportunities such as hyphens, a word hanging at the edge), with a
 * proportional face (an average width is assumed), with wide or combining
 * characters, and it knows nothing of right-to-left runs.
 */
export function caretBox(
  look: Pick<BlockLook, 'family' | 'sizePt' | 'lineHeightIn' | 'align'>,
  text: string,
  offset: number,
  widthIn: number
): CaretBox {
  const charIn = charWidthIn(look);
  const columns = Math.max(1, Math.floor(widthIn / charIn + 1e-6));
  const lines = wrapLines(text, columns);
  const at = Math.max(0, Math.min(text.length, Math.round(offset)));
  let line = lines.length - 1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const last = i === lines.length - 1;
    // The end of a wrapped line is the start of the next; the end of a line before a newline is its own.
    const softEnd = !last && lines[i + 1]!.start === l.end;
    if (at >= l.start && (softEnd ? at < l.end : at <= l.end)) {
      line = i;
      break;
    }
  }
  const l = lines[line]!;
  const column = at - l.start;
  // What the line shows: without the space it was broken at.
  const shown = text.slice(l.start, l.end).replace(/ +$/, '').length;
  const free = Math.max(0, widthIn - shown * charIn);
  const lineLeft =
    look.align === 'center' ? free / 2 : look.align === 'right' ? free : 0;
  return {
    leftIn: Math.min(widthIn, lineLeft + column * charIn),
    topIn: line * look.lineHeightIn,
    heightIn: look.lineHeightIn,
    line,
    column,
  };
}
