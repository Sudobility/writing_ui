import type {
  DocumentModel,
  StyleDef,
  StyleRole,
} from '@sudobility/writing_core';
import { styleForRole } from './paste-classify';
import type { PlainPos } from './editor-host';

/**
 * Copy and paste that keep each element's type. Copying from the editor
 * carries the elements themselves (type and text), so a paste reads them back
 * and guesses nothing; text from anywhere else is classified by how it reads
 * (`paste-classify.ts`).
 *
 * Only the platform-free part lives here: the serialization (plain text, the
 * custom-MIME JSON, the HTML carrier) and reading it back from strings. Each
 * app's editor moves the strings to and from its own clipboard (a
 * `DataTransfer` on the web, the native clipboard on React Native).
 */
export const WUI_MIME = 'application/x-wui-elements+json';
/** The attribute of the `text/html` carrier that holds the payload JSON. */
export const WUI_HTML_ATTR = 'data-wui-elements';
const HTML_ATTR = WUI_HTML_ATTR;

export interface ClipElement {
  /** The style id in the source document's template. */
  style: string;
  role?: StyleRole;
  text: string;
}

export interface ClipPayload {
  v: 1;
  elements: ClipElement[];
}

const SPEECH: ReadonlySet<string> = new Set([
  'character',
  'parenthetical',
  'dialogue',
]);

/** The selected elements, the first and the last cut to the selection. Text is as stored, not as shown. */
export function collectSelection(
  model: DocumentModel,
  from: PlainPos,
  to: PlainPos
): ClipElement[] {
  const a = model.indexOf(from.elementId as never);
  const b = model.indexOf(to.elementId as never);
  if (a < 0 || b < a) return [];
  const views = model.elements({ from: a, to: b + 1 });
  const styles = model.template().styles;
  return views.map((v, i) => {
    const plain = v.text.plain;
    const start = i === 0 ? from.offset : 0;
    const end = i === views.length - 1 ? to.offset : plain.length;
    const role = styles.find(s => s.id === v.style)?.role;
    return {
      style: String(v.style),
      ...(role ? { role } : {}),
      text: plain.slice(start, end),
    };
  });
}

/**
 * Plain text for other programs, in Fountain's shape: elements separated by a blank line, the parts of one speech
 * (cue, parenthetical, dialogue) on consecutive lines. Elements shown in capitals are written in capitals.
 */
export function toPlainText(
  elements: readonly ClipElement[],
  allCaps: (style: string) => boolean,
  language?: string
): string {
  let out = '';
  elements.forEach((e, i) => {
    const prev = elements[i - 1];
    if (prev)
      out +=
        prev.role &&
        e.role &&
        SPEECH.has(prev.role) &&
        SPEECH.has(e.role) &&
        e.role !== 'character'
          ? '\n'
          : '\n\n';
    out += allCaps(e.style) ? e.text.toLocaleUpperCase(language) : e.text;
  });
  return out;
}

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const unescapeHtml = (s: string): string =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');

export function toHtml(payload: ClipPayload, plain: string): string {
  const body = plain
    .split('\n')
    .map(l => `<p>${escapeHtml(l) || '<br>'}</p>`)
    .join('');
  return `<div ${HTML_ATTR}="${escapeHtml(JSON.stringify(payload))}">${body}</div>`;
}

/** Reads the JSON a clipboard carrier holds; null when it is not this editor's payload. */
export function parseClipPayload(
  json: string | null | undefined
): ClipPayload | null {
  if (!json) return null;
  try {
    const p = JSON.parse(json) as Partial<ClipPayload>;
    if (p?.v !== 1 || !Array.isArray(p.elements)) return null;
    const elements = p.elements.filter(
      (e): e is ClipElement =>
        !!e && typeof e.style === 'string' && typeof e.text === 'string'
    );
    return elements.length > 0 ? { v: 1, elements } : null;
  } catch {
    return null;
  }
}

const HTML_ATTR_RE = new RegExp(`${HTML_ATTR}="([^"]*)"`);

/**
 * The elements a paste carries, or null when the text did not come from the
 * editor. Takes the clipboard's raw strings: the custom-MIME JSON if the
 * platform kept it, else the JSON embedded in the HTML carrier (read with a
 * regex; a web editor may parse the HTML itself and call `parseClipPayload`).
 */
export function readPayload(
  custom: string | null | undefined,
  html?: string | null
): ClipPayload | null {
  const direct = parseClipPayload(custom ?? null);
  if (direct) return direct;
  if (!html || !html.includes(HTML_ATTR)) return null;
  const m = HTML_ATTR_RE.exec(html);
  return m ? parseClipPayload(unescapeHtml(m[1]!)) : null;
}

/** The style a pasted element gets here: its own when this template has it, else this template's style for its role. */
export function styleFor(
  styles: readonly StyleDef[],
  el: ClipElement
): StyleDef {
  return (
    styles.find(s => s.id === el.style) ??
    styleForRole(styles, el.role ?? 'action')
  );
}
