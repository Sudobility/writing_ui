// The looks both platforms draw from: computed once, as plain data
// (inches, points, a pair of font family names), and the one text diff both
// editors read a native edit with.
import { describe, expect, it } from 'vitest';
import { cssFontFamily } from '../src';
import {
  MIN_LINE_WIDTH_EMU,
  blockLook,
  caretBox,
  charWidthIn,
  faceFamilies,
  fontFamilies,
  isFixedPitch,
  lineBox,
  pageRuns,
  runLook,
  wrapLines,
} from '../src/layout/geometry';
import { textChange } from '../src/editing/text-change';
import { createMemoryHost } from './memory-host';

describe('font families', () => {
  it('names a template family for both platforms from one table', () => {
    for (const mono of ['courier-screenplay', 'courier-new', 'mono'])
      expect(fontFamilies(mono)).toEqual({
        css: '"Courier Prime", "Courier New", Courier, monospace',
        native: 'Courier Prime',
      });
    expect(fontFamilies('georgia')).toEqual({
      css: 'Georgia, "Times New Roman", serif',
      native: 'Georgia',
    });
    expect(fontFamilies('times').native).toBe('Times New Roman');
    expect(fontFamilies('sans')).toEqual({
      css: 'Arial, Helvetica, sans-serif',
      native: 'Helvetica',
    });
    expect(fontFamilies('unknown')).toEqual({
      css: 'inherit',
      native: undefined,
    });
    expect(cssFontFamily('calibri')).toBe(fontFamilies('calibri').css);
  });

  it('names a layout engine face the same way', () => {
    expect(faceFamilies('courier-prime:bold')).toBe(fontFamilies('mono'));
    expect(faceFamilies('carlito:regular')).toEqual({
      css: 'Carlito, Calibri, sans-serif',
      native: 'Carlito',
    });
    expect(faceFamilies('nope:regular').native).toBeUndefined();
  });
});

describe('the look of an element', () => {
  it('is the template geometry in inches and points', () => {
    const host = createMemoryHost();
    const { model } = host;
    const lpi = model.template().page.linesPerInch;
    const [heading, , , dialogue] = model
      .elements()
      .map(e => blockLook(model.resolveStyle(e.id), lpi));
    expect(dialogue).toMatchObject({
      marginLeftIn: 1,
      marginRightIn: 1.5,
      lineHeightIn: 1 / lpi,
      sizePt: 12,
      bold: false,
      color: undefined, // plain black is the page's ink
      direction: undefined,
    });
    expect(dialogue!.family.native).toBe('Courier Prime');
    expect(heading!.allCaps).toBe(true);
    expect(heading!.marginTopIn).toBeGreaterThan(0);
    host.dispose();
  });

  it("maps a run's marks; a note anchor is tinted unless the writer highlighted it", () => {
    expect(runLook({})).toBeUndefined();
    expect(runLook({ b: true, i: true, u: 'single', s: true })).toEqual({
      bold: true,
      italic: true,
      underline: true,
      strike: true,
    });
    expect(runLook({ va: 'super', sc: true, fc: '#123456' })).toEqual({
      shift: 'super',
      smallCaps: true,
      color: '#123456',
    });
    expect(runLook({ 'n:abc': true })).toEqual({ noted: true });
    expect(runLook({ 'n:abc': true, hl: '#ffff00' })).toEqual({
      highlight: '#ffff00',
    });
    expect(runLook({ nospell: true, lang: 'fr' })).toBeUndefined();
  });
});

describe('a laid out line', () => {
  it('is boxed in inches, never narrower than a quarter inch', () => {
    expect(lineBox({ x: 914400, y: 1828800, width: 0, pitch: 152400 })).toEqual(
      { leftIn: 1, topIn: 2, widthIn: 0.25, heightIn: 1 / 6 }
    );
    expect(MIN_LINE_WIDTH_EMU).toBe(228600);
  });

  it('positions each run from the line and names its face, ink and decoration', () => {
    const run = {
      text: 'A',
      x: 1371600,
      width: 91440,
      sizeEmu: 152400,
      faceId: 'courier-prime:bold-italic',
      synthBold: false,
      synthItalic: false,
      style: {
        underline: 'dotted',
        strike: true,
        color: '#000000',
        background: '#ff0',
      },
    };
    const plain = {
      ...run,
      x: 914400,
      faceId: 'gelasio:regular',
      synthBold: true,
      style: { underline: 'none', strike: false, color: '#112233' },
    };
    expect(pageRuns([run, plain] as never, 914400)).toEqual([
      {
        text: 'A',
        leftIn: 0.5,
        sizeIn: 1 / 6,
        family: fontFamilies('mono'),
        bold: true,
        italic: true,
        underline: 'dotted',
        strike: true,
        color: undefined, // the sheet's ink
        background: '#ff0',
      },
      {
        text: 'A',
        leftIn: 0,
        sizeIn: 1 / 6,
        family: { css: 'Gelasio, Georgia, serif', native: 'Gelasio' },
        bold: true, // synthesized
        italic: false,
        underline: 'none',
        strike: false,
        color: '#112233',
        background: undefined,
      },
    ]);
  });
});

describe('textChange', () => {
  it('finds the one replaced range between two versions of a text', () => {
    expect(textChange('hello', 'help')).toEqual({
      start: 3,
      end: 5,
      inserted: 'p',
    });
    expect(textChange('abc', 'abXc')).toEqual({
      start: 2,
      end: 2,
      inserted: 'X',
    });
    expect(textChange('aaa', 'aa')).toEqual({ start: 2, end: 3, inserted: '' });
    expect(textChange('', 'x')).toEqual({ start: 0, end: 0, inserted: 'x' });
  });

  it('never splits a surrogate pair', () => {
    // 😀 U+1F600 and 😁 U+1F601 share their high surrogate.
    expect(textChange('a😀b', 'a😁b')).toEqual({
      start: 1,
      end: 3,
      inserted: '😁',
    });
  });
});

describe('a caret from an offset (the React Native measurement)', () => {
  const courier = {
    family: fontFamilies('courier-screenplay'),
    sizePt: 12,
    lineHeightIn: 1 / 6,
    align: 'left' as const,
  };
  const slice = (text: string, lines: { start: number; end: number }[]) =>
    lines.map(l => text.slice(l.start, l.end));

  it('Courier at 12 pt is ten characters an inch; another face is an average', () => {
    expect(isFixedPitch(courier)).toBe(true);
    expect(charWidthIn(courier)).toBeCloseTo(0.1);
    const times = { family: fontFamilies('times'), sizePt: 12 };
    expect(isFixedPitch(times)).toBe(false);
    expect(charWidthIn(times)).toBeCloseTo(12 / 72 / 2);
  });

  it('wraps at the last space that fits; the space stays on its line', () => {
    const text = 'The rain keeps falling on the empty street';
    expect(slice(text, wrapLines(text, 12))).toEqual([
      'The rain ',
      'keeps ',
      'falling on ',
      'the empty ',
      'street',
    ]);
    // A space exactly one past the last column hangs: the word before it still fits.
    expect(slice('abcde fghij', wrapLines('abcde fghij', 5))).toEqual([
      'abcde ',
      'fghij',
    ]);
  });

  it('breaks a word longer than a line, keeps newlines, and always has a line', () => {
    expect(slice('abcdefghij', wrapLines('abcdefghij', 4))).toEqual([
      'abcd',
      'efgh',
      'ij',
    ]);
    expect(slice('ab\n\ncd', wrapLines('ab\n\ncd', 10))).toEqual([
      'ab',
      '',
      'cd',
    ]);
    expect(wrapLines('', 10)).toEqual([{ start: 0, end: 0 }]);
    expect(wrapLines('abc', 0)).toHaveLength(3); // never fewer than one column
  });

  it('places the caret on the line and column of the offset', () => {
    const text = 'The rain keeps falling on the empty street';
    // 1.2 in wide: twelve characters a line.
    const at = (offset: number) => caretBox(courier, text, offset, 1.2);
    expect(at(0)).toMatchObject({ line: 0, column: 0, leftIn: 0, topIn: 0 });
    expect(at(4).leftIn).toBeCloseTo(0.4);
    // Offset 9 is the wrap: the caret is at the start of the second line.
    expect(at(9)).toMatchObject({ line: 1, column: 0, leftIn: 0 });
    expect(at(9).topIn).toBeCloseTo(1 / 6);
    expect(at(12)).toMatchObject({ line: 1, column: 3 });
    expect(at(12).leftIn).toBeCloseTo(0.3);
    // The end of the text is the end of the last line.
    expect(at(text.length)).toMatchObject({ line: 4, column: 6 });
    expect(at(text.length).topIn).toBeCloseTo(4 / 6);
    expect(at(text.length).heightIn).toBeCloseTo(1 / 6);
    // Out of range offsets are clamped.
    expect(at(-5)).toMatchObject({ line: 0, column: 0 });
    expect(at(999)).toMatchObject({ line: 4, column: 6 });
  });

  it('a caret before a newline stays on its line; after it, starts the next', () => {
    expect(caretBox(courier, 'ab\ncd', 2, 3)).toMatchObject({
      line: 0,
      column: 2,
    });
    expect(caretBox(courier, 'ab\ncd', 3, 3)).toMatchObject({
      line: 1,
      column: 0,
    });
    // An empty element: one line, the caret at its start.
    expect(caretBox(courier, '', 0, 3)).toMatchObject({
      line: 0,
      column: 0,
      leftIn: 0,
      topIn: 0,
    });
  });

  it('follows the alignment of the line, and never leaves the box', () => {
    const centre = { ...courier, align: 'center' as const };
    const right = { ...courier, align: 'right' as const };
    // "CUT TO:" is 7 characters (0.7 in) in a 2 in box.
    expect(caretBox(centre, 'CUT TO:', 0, 2).leftIn).toBeCloseTo(0.65);
    expect(caretBox(centre, 'CUT TO:', 7, 2).leftIn).toBeCloseTo(1.35);
    expect(caretBox(right, 'CUT TO:', 0, 2).leftIn).toBeCloseTo(1.3);
    expect(caretBox(right, 'CUT TO:', 7, 2).leftIn).toBeCloseTo(2);
    // A hanging space past the last column does not push the caret out of the box.
    expect(caretBox(courier, 'abcde fghij', 6, 0.5)).toMatchObject({
      line: 1,
      column: 0,
    });
    expect(caretBox(courier, 'abcde    ', 9, 0.5).leftIn).toBeLessThanOrEqual(
      0.5
    );
  });
});
