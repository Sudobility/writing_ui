import {
  WUI_HTML_ATTR,
  WUI_MIME,
  parseClipPayload,
  type ClipPayload,
} from '../editing/clipboard';

// The browser half of the clipboard: reading the payload back from a `DataTransfer`. What goes on the clipboard
// (plain text, the custom-MIME JSON, the HTML carrier) is built by `@sudobility/writing_ui`, the same on every
// platform, so text copied here pastes with its types in the React Native app and the other way round.
export {
  WUI_MIME,
  collectSelection,
  styleFor,
  toHtml,
  toPlainText,
  type ClipElement,
  type ClipPayload,
} from '../editing/clipboard';

/**
 * The elements a paste carries, or null when the text did not come from the editor. Two carriers, because not
 * every browser hands a custom clipboard type back on paste: the custom MIME type, and the same JSON in a `data-`
 * attribute of the `text/html` flavour (read with a real HTML parse: a browser may re-serialize what it stores).
 */
export function readPayload(
  data: Pick<DataTransfer, 'getData'> | null | undefined
): ClipPayload | null {
  if (!data) return null;
  const direct = parseClipPayload(data.getData(WUI_MIME));
  if (direct) return direct;
  const html = data.getData('text/html');
  if (!html || !html.includes(WUI_HTML_ATTR)) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return parseClipPayload(
    doc.querySelector(`[${WUI_HTML_ATTR}]`)?.getAttribute(WUI_HTML_ATTR)
  );
}
