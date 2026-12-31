// Colours come from the design theme (semantic Tailwind classes, or the
// theme's CSS variables in editor.css), so light and dark both work. This
// fails when a literal colour comes back anywhere in `src`.
import { describe, expect, it } from 'vitest';
import { inkColor } from '../src';

// This package has no Node types (the shared tsconfig), so `node:fs` is
// described here, as far as this file uses it.
interface Fs {
  readdirSync(dir: string, options: { recursive: true }): string[];
  readFileSync(file: string, encoding: 'utf8'): string;
}
// @ts-expect-error -- no type declarations for node:fs in this package
const fs: Fs = await import('node:fs');
// This file's own path with `tests/<file>` swapped for `src/`.
const SRC = decodeURIComponent(
  import.meta.url.replace(/^file:\/\//, '').replace(/tests\/[^/]*$/, 'src/')
);

/** Every source file of the library, by its path under `src`. */
const sources: Record<string, string> = Object.fromEntries(
  fs
    .readdirSync(SRC, { recursive: true })
    .map(f => f.split('\\').join('/'))
    .filter(f => /\.(ts|tsx|css)$/.test(f))
    .map(f => [f, fs.readFileSync(SRC + f, 'utf8')])
);
const files = Object.keys(sources);

/** Source without comments, line numbers kept. */
function code(text: string): string[] {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .split('\n')
    .map(line => line.replace(/(^|\s)\/\/.*$/, ''));
}

/**
 * The only literal colours allowed, each because it is content and not
 * chrome (CLAUDE.md, "Colours", lists them with the reason).
 */
const ALLOWED: Record<string, RegExp[]> = {
  // A printed sheet is white paper with black ink, whatever the theme on screen.
  'platform/styles/editor.css': [
    /^\s*background: #fff;$/,
    /^\s*color: #000;$/,
    // A collaborator's name on that collaborator's own colour (data).
    /^\s*color: var\(--wui-remote-ink, #fff\);$/,
  ],
  // Not drawn: the values a template's "no colour of its own" is recognised by.
  'layout/geometry.ts': [
    /c === DEFAULT_INK \|\| c === '#000'/,
    /^const DEFAULT_INK = '#000000';$/,
  ],
};

const LITERAL = [
  /#[0-9a-fA-F]{3,8}\b/, // hex
  /\b(rgb|hsl)a?\(\s*[\d.]/, // rgb(1,2,3) / hsl(210 50% 40%): numbers, not a variable
  // Tailwind palette classes and plain black / white.
  /\b(bg|text|border|ring|fill|stroke|from|to|via|shadow|outline|decoration|placeholder|divide|caret|accent)(-[a-z])?-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/,
  /\b(bg|text|border|ring|fill|stroke)-(white|black)\b/,
  // A colour property set to a string literal (StyleSheet, inline style).
  /\b(color|backgroundColor|borderColor|border(Top|Left|Right|Bottom)Color|shadowColor|placeholderTextColor|tintColor)\s*[:=]\s*\{?\s*['"`](?!hsl\(var\(|var\()/,
];

/** The theme's colour tokens (`@sudobility/design` `ThemeTokens`). */
const TOKENS = new Set([
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'success',
  'success-foreground',
  'warning',
  'warning-foreground',
  'info',
  'info-foreground',
  'border',
  'input',
  'ring',
]);

describe('theme colours', () => {
  it('scans the library', () => {
    expect(files.length).toBeGreaterThan(30);
    expect(files.some(f => f.endsWith('editor.css'))).toBe(true);
  });

  it('no literal colour in src (hex, rgb/hsl numbers, palette classes, colour props)', () => {
    const found: string[] = [];
    for (const rel of files) {
      code(sources[rel]!).forEach((line, i) => {
        if (!LITERAL.some(re => re.test(line))) return;
        if (ALLOWED[rel]?.some(re => re.test(line))) return;
        found.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });

  it('every allowed exception is still there (drop it from the list when it goes)', () => {
    for (const [rel, allowed] of Object.entries(ALLOWED)) {
      const lines = code(sources[rel]!);
      for (const re of allowed)
        expect(
          lines.some(l => re.test(l)),
          `${rel} ${re}`
        ).toBe(true);
    }
  });

  it('editor.css draws with theme tokens that exist', () => {
    const css = code(sources['platform/styles/editor.css']!).join('\n');
    const used = [...css.matchAll(/hsl\(var\(--([a-z-]+)\)/g)].map(m => m[1]!);
    expect(used.length).toBeGreaterThan(20);
    expect(used.filter(t => !TOKENS.has(t))).toEqual([]);
    // The desk, the paper and the ink are the theme's.
    expect(css).toMatch(/\.wui-page \{[^}]*hsl\(var\(--card\)\)/);
    expect(css).toMatch(/\.wui-page \{[^}]*hsl\(var\(--card-foreground\)\)/);
    expect(css).toMatch(/\.wui-editor \{[^}]*hsl\(var\(--muted\)\)/);
    expect(css).toMatch(/\.wui-sheet \{[^}]*hsl\(var\(--card\)\)/);
  });

  it("the detector catches what it is for, and passes the theme's own", () => {
    const hit = (s: string) => LITERAL.some(re => re.test(s));
    for (const bad of [
      "color: '#6b7280'",
      'background: #fff;',
      'box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);',
      "className='bg-gray-100 p-2'",
      "'text-white'",
      "backgroundColor: 'red'",
      "placeholderTextColor='#9ca3af'",
      'border-l-amber-500',
    ])
      expect(hit(bad), bad).toBe(true);
    for (const good of [
      'background: hsl(var(--card));',
      "'border-border bg-primary/10 text-muted-foreground'",
      'color: line.revisionMark.color,',
      '{ borderLeftColor: accent.color }',
      'color: inherit;',
      'box-shadow: var(--shadow-md);',
    ])
      expect(hit(good), good).toBe(false);
  });

  it("a template's plain black is the page's ink; a chosen colour is kept", () => {
    expect(inkColor('#000000')).toBeUndefined();
    expect(inkColor('#000')).toBeUndefined();
    expect(inkColor(undefined)).toBeUndefined();
    expect(inkColor('#224466')).toBe('#224466');
    expect(inkColor('#6B6B6B')).toBe('#6B6B6B');
  });
});
