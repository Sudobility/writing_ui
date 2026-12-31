import type { BatchResult } from '@sudobility/writing_core';
import {
  EL_ATTR,
  blocksOf,
  domPointToPlain,
  findBlock,
  readDomSelection,
  type DomSelection,
} from './dom-positions';
import { wuiDebug } from '../editing/debug';
import {
  createCommandController,
  type OrderedSelection,
} from '../editing/input-commands';
import { textChange } from '../editing/text-change';
import { WUI_MIME, readPayload } from './clipboard';
import type { CueCompletion } from './EditorSurface.types';
import type { PlainPos, ScriptEditorHost } from '../editing/editor-host';

export interface InputEnv {
  host: () => ScriptEditorHost;
  root: () => HTMLElement | null;
  readOnly: () => boolean;
  /** Where the caret goes once React has re-rendered from the model. `null` clears it. */
  setCaret: (anchor: PlainPos | null, head?: PlainPos) => void;
  /** Force React to discard and rebuild one element's DOM (used after IME composition). */
  remount: (elementId: string) => void;
  /** Restore the controlled DOM if a browser edit changed the block structure. */
  resetDom: () => void;
  /** The element whose DOM the browser owns right now (IME composition); React must not touch it. */
  setComposing: (elementId: string | null) => void;
  /** An element's type was changed from the keyboard (Tab, Cmd/Ctrl+number): the editor shows the type at the caret. */
  typeChanged?: (elementId: string) => void;
  /** The open list of character names, if one is open: it gets the keys that operate it. */
  completion?: () => CueCompletion | null;
}

/**
 * Turns DOM events on the controlled contenteditable into `writing_core` commands. The DOM is never
 * allowed to change on its own (every `beforeinput` is cancelled), except during IME composition.
 * After each command the caret is handed to `env.setCaret`, which restores it after the re-render.
 */
export function createInputController(env: InputEnv) {
  let composing: { from: PlainPos; to: PlainPos; oldText: string } | null =
    null;
  const readSelectionOnly = (): DomSelection | null => {
    const root = env.root();
    return root ? readDomSelection(root) : null;
  };
  // What a gesture does to the document is shared with the React Native editor; this file sources the gestures
  // from DOM events and the selection from the DOM.
  const commands = createCommandController({
    host: env.host,
    readOnly: env.readOnly,
    attached: () => env.root() !== null,
    selection: readSelectionOnly,
    setCaret: env.setCaret,
    typeChanged: id => env.typeChanged?.(id),
  });
  const {
    model,
    range,
    order,
    exec,
    deleteSelectionAndCaret,
    insertText,
    enter,
    insertSoftReturn,
    deleteBackward,
    deleteForward,
    deleteToEdge,
    paste,
    pasteElements,
    completeCue,
    toggleMark,
    history,
    tab,
    applyStyle,
    styleShortcut,
  } = commands;

  /** What the selection holds, put on the clipboard as text for other programs and as typed elements for the editor. */
  function writeClipboard(e: ClipboardEvent): OrderedSelection | null {
    const sel = readSelectionOnly();
    const data = e.clipboardData;
    if (!sel || !data) return null;
    const out = commands.copySelection();
    if (!out) return null;
    e.preventDefault();
    data.setData('text/plain', out.plain);
    data.setData('text/html', out.html);
    try {
      data.setData(WUI_MIME, out.custom);
    } catch {
      // a browser that refuses custom types: the html flavour carries the elements
    }
    return order(sel);
  }

  function onCopy(e: ClipboardEvent): void {
    if (composing) return;
    writeClipboard(e);
  }

  function onCut(e: ClipboardEvent): void {
    if (composing) return;
    if (env.readOnly()) return void writeClipboard(e);
    const o = writeClipboard(e);
    if (o) deleteSelectionAndCaret(o);
  }

  /** The `paste` event, not `beforeinput`: only here does the clipboard hand back every flavour that was copied. */
  function onPaste(e: ClipboardEvent): void {
    if (composing) return;
    e.preventDefault();
    if (env.readOnly()) return;
    const payload = readPayload(e.clipboardData);
    if (payload) return pasteElements(payload);
    paste(e.clipboardData?.getData('text/plain') ?? '');
  }

  function onBeforeInput(e: InputEvent): void {
    wuiDebug('beforeinput', { inputType: e.inputType, data: e.data ?? null });
    if (composing || e.isComposing) return; // the browser owns the composing element
    if (env.readOnly()) {
      e.preventDefault();
      return;
    }
    // Non-cancelable native edits must be reconciled once, after the browser changes the DOM.
    if (!e.cancelable) return;
    if (e.inputType === 'insertReplacementText') {
      const root = env.root();
      if (!root) return;
      const targets = e.getTargetRanges?.() ?? [];
      const target = targets[0];
      const anchor = target
        ? domPointToPlain(root, target.startContainer, target.startOffset)
        : null;
      const head = target
        ? domPointToPlain(root, target.endContainer, target.endOffset)
        : null;
      const sel = target
        ? anchor && head
          ? { anchor, head }
          : null
        : readDomSelection(root);
      const data = e.data ?? e.dataTransfer?.getData('text/plain');
      // Some browsers omit the target/data, or leave the caret outside the corrected word.
      // Let them finish and read the actual edit in onInput; never insert a guess at the caret.
      if (targets.length > 1 || !sel || data == null) return;
      const o = order(sel);
      if (o.collapsed || o.from.elementId !== o.to.elementId) return;
      e.preventDefault();
      const res = exec(
        [
          {
            id: 'text.replaceRange',
            params: { range: range(o.from, o.to), text: data },
          },
        ],
        'local-command'
      );
      if (res.ok)
        env.setCaret({
          elementId: o.from.elementId,
          offset: o.from.offset + data.length,
        });
      return;
    }
    e.preventDefault();
    switch (e.inputType) {
      case 'insertText': {
        const data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
        if (data) insertText(data);
        return;
      }
      case 'insertParagraph':
        return enter();
      case 'insertLineBreak':
        return insertSoftReturn();
      case 'deleteContentBackward':
        return deleteBackward('char');
      case 'deleteContentForward':
        return deleteForward('char');
      case 'deleteWordBackward':
        return deleteBackward('word');
      case 'deleteWordForward':
        return deleteForward('word');
      case 'deleteSoftLineBackward':
      case 'deleteHardLineBackward':
        return deleteToEdge('backward');
      case 'deleteSoftLineForward':
      case 'deleteHardLineForward':
        return deleteToEdge('forward');
      case 'deleteByCut':
      case 'deleteContent': {
        const sel = readSelectionOnly();
        if (!sel) return;
        const o = order(sel);
        if (!o.collapsed) deleteSelectionAndCaret(o);
        return;
      }
      case 'insertFromPaste':
      case 'insertFromPasteAsQuotation':
        return paste(e.dataTransfer?.getData('text/plain') ?? e.data ?? '');
      case 'historyUndo':
        return history('undo');
      case 'historyRedo':
        return history('redo');
      case 'formatBold':
        return toggleMark('b');
      case 'formatItalic':
        return toggleMark('i');
      case 'formatUnderline':
        return toggleMark('u');
      default:
        return; // drag/drop and other formats: not supported, and the DOM stays untouched
    }
  }

  /**
   * Native spelling can bypass beforeinput or make it non-cancelable. Reconcile only an in-block
   * text edit, through the usual command/undo/sync path, then rebuild the browser-mutated block.
   * IME owns its DOM until compositionend. Unknown structural edits are reverted, never guessed.
   */
  function onInput(e: InputEvent): void {
    if (composing || e.isComposing) return;
    const root = env.root();
    if (!root) return;
    const blocks = blocksOf(root);
    const elements = model().elements();
    if (
      blocks.length !== elements.length ||
      root.childNodes.length !== blocks.length ||
      blocks.some((b, i) => b.getAttribute(EL_ATTR) !== String(elements[i]!.id))
    ) {
      env.resetDom();
      return;
    }
    const changed = blocks.flatMap((block, i) => {
      const view = elements[i]!;
      const text = block.textContent ?? '';
      return text === view.text.plain ? [] : [{ view, text }];
    });
    if (!changed.length) return;
    const sel = readDomSelection(root);
    // Discard browser-created text nodes even if the command below is refused.
    for (const { view } of changed) env.remount(String(view.id));
    if (
      env.readOnly() ||
      changed.length !== 1 ||
      (e.inputType !== 'insertReplacementText' && e.inputType !== 'insertText')
    )
      return;
    const { view, text } = changed[0]!;
    const {
      start,
      end,
      inserted: replacement,
    } = textChange(view.text.plain, text);
    const from = { elementId: String(view.id), offset: start };
    const to = { elementId: String(view.id), offset: end };
    const res = exec(
      [
        {
          id: 'text.replaceRange',
          params: { range: range(from, to), text: replacement },
        },
      ],
      'local-command'
    );
    if (!res.ok) {
      env.setCaret(from);
      return;
    }
    if (sel) env.setCaret(sel.anchor, sel.head);
    else
      env.setCaret({
        elementId: from.elementId,
        offset: start + replacement.length,
      });
  }

  function onKeyDown(e: KeyboardEvent): void {
    wuiDebug('keydown', {
      key: e.key,
      meta: e.metaKey,
      ctrl: e.ctrlKey,
      alt: e.altKey,
      shift: e.shiftKey,
    });
    if (e.isComposing || e.keyCode === 229 || composing) return;
    if (env.readOnly()) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const list = !mod && !e.altKey && !e.shiftKey ? env.completion?.() : null;
    if (list) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        e.preventDefault();
        return list.move(key === 'ArrowDown' ? 1 : -1);
      }
      if (key === 'Escape') {
        e.preventDefault();
        return list.close();
      }
      const name = key === 'Enter' ? list.current() : null;
      if (name) {
        e.preventDefault();
        return completeCue(name, true);
      }
    }
    if (key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      return tab(e.shiftKey ? 'back' : 'forward');
    }
    if (!mod || e.altKey) return;
    const lower = key.length === 1 ? key.toLowerCase() : key;
    if (lower === 'b' || lower === 'i' || lower === 'u') {
      e.preventDefault();
      return toggleMark(lower);
    }
    if (lower === 'z') {
      e.preventDefault();
      return history(e.shiftKey ? 'redo' : 'undo');
    }
    if (lower === 'y' && !e.metaKey) {
      e.preventDefault();
      return history('redo');
    }
    if (/^[0-9]$/.test(key) && !e.shiftKey) {
      if (styleShortcut(Number(key))) e.preventDefault();
    }
  }

  function onCompositionStart(): void {
    const root = env.root();
    const sel = root ? readDomSelection(root) : null;
    if (!sel) return;
    const o = order(sel);
    const view = model().element(o.from.elementId as never);
    composing = { from: o.from, to: o.to, oldText: view?.text.plain ?? '' };
    env.setComposing(o.from.elementId);
  }

  function onCompositionEnd(e: CompositionEvent): void {
    const c = composing;
    composing = null;
    env.setComposing(null);
    if (!c) return;
    const root = env.root();
    const id = c.from.elementId;
    let composed = e.data ?? '';
    if (root && c.from.elementId === c.to.elementId) {
      const block = findBlock(root, id);
      const dom = block?.textContent ?? '';
      const prefix = c.oldText.slice(0, c.from.offset);
      const suffix = c.oldText.slice(c.to.offset);
      if (
        dom.startsWith(prefix) &&
        dom.endsWith(suffix) &&
        dom.length >= prefix.length + suffix.length
      )
        composed = dom.slice(prefix.length, dom.length - suffix.length);
    }
    env.remount(id); // drop whatever the browser did to the DOM; re-render from the model
    if (env.readOnly()) return;
    const collapsed =
      c.from.elementId === c.to.elementId && c.from.offset === c.to.offset;
    let res: BatchResult | null = null;
    if (composed)
      res = exec(
        [
          {
            id: 'text.replaceRange',
            params: { range: range(c.from, c.to), text: composed },
          },
        ],
        'local-typing'
      );
    else if (!collapsed)
      res = exec(
        [{ id: 'text.deleteRange', params: { range: range(c.from, c.to) } }],
        'local-command'
      );
    if (res && !res.ok) return env.setCaret(c.from);
    env.setCaret({ elementId: id, offset: c.from.offset + composed.length });
  }

  return {
    onBeforeInput,
    onInput,
    onKeyDown,
    onCompositionStart,
    onCompositionEnd,
    onCopy,
    onCut,
    onPaste,
    completeCue,
    applyStyle,
    EL_ATTR,
  };
}

export type InputController = ReturnType<typeof createInputController>;
