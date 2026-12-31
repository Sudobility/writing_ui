import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_PARENS,
  ElementStylePicker,
  SelectionStore,
  WUI_HTML_ATTR,
  beforeClosingParen,
  classifyPastedText,
  collectSelection,
  cycleStyles,
  defaultSpellingPolicy,
  getSelectionStore,
  knownCueNames,
  matchCueNames,
  nextStyle,
  parseClipPayload,
  plainToYIndex,
  readPayload,
  styleChange,
  styleFor,
  styleForRole,
  toHtml,
  toPlainText,
  wuiDebug,
  yIndexToPlain,
  type ClipPayload,
} from '../src';
import { createMemoryHost, type MemoryHost } from './memory-host';
import { renderWithHost } from './render';

let host: MemoryHost;
const ids = () => host.model.elements().map(e => String(e.id));
const stylesOf = () => host.model.elements().map(e => String(e.style));
const at = (i: number, offset = 0) => ({ elementId: ids()[i]!, offset });

beforeEach(() => {
  host = createMemoryHost({
    seed: [
      { style: 'st_scene_heading', text: 'int. kitchen - day' },
      { style: 'st_action', text: 'Adam enters.' },
      { style: 'st_character', text: 'Adam' },
      { style: 'st_parenthetical', text: '(quietly)' },
      { style: 'st_dialogue', text: 'Hello.' },
      { style: 'st_character', text: "Anker (CONT'D)" },
      { style: 'st_dialogue', text: 'Hi.' },
      { style: 'st_action', text: '' },
    ],
  });
});
afterEach(() => {
  host.dispose();
});

describe('ElementStylePicker', () => {
  const select = (anchor: number, head = anchor) =>
    act(() =>
      getSelectionStore(host).set({ anchor: at(anchor), head: at(head) })
    );

  it('is disabled without a selection and shows the placeholder entry', () => {
    renderWithHost(<ElementStylePicker host={host} />);
    const trigger = screen.getByRole('combobox');
    expect(trigger).toBeDisabled();
    expect(trigger.textContent).toContain('—');
  });

  it('shows the style of the selected element and follows the selection', () => {
    renderWithHost(<ElementStylePicker host={host} />);
    select(0);
    expect(screen.getByRole('combobox')).not.toBeDisabled();
    expect(screen.getByRole('combobox').textContent).toContain('Scene Heading');
    select(4);
    expect(screen.getByRole('combobox').textContent).toContain('Dialogue');
  });

  it('says Mixed for a selection over several styles, in the host language', () => {
    renderWithHost(<ElementStylePicker host={host} />, {
      texts: { stylePicker: { mixed: 'Mélangé' } },
    });
    select(1, 4);
    expect(screen.getByRole('combobox').textContent).toContain('Mélangé');
  });

  it('stays disabled when told to', () => {
    renderWithHost(<ElementStylePicker host={host} disabled />);
    select(0);
    expect(screen.getByRole('combobox')).toBeDisabled();
  });
});

describe('selection store', () => {
  it('is one store per host, notifies on a real change only', () => {
    const store = getSelectionStore(host);
    expect(getSelectionStore(host)).toBe(store);
    expect(store).toBeInstanceOf(SelectionStore);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.set({ anchor: at(0), head: at(0) });
    store.set({ anchor: at(0), head: at(0) });
    expect(listener).toHaveBeenCalledTimes(1);
    store.set(null);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.get()).toBeNull();
    off();
    store.set({ anchor: at(1), head: at(1) });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('positions', () => {
  it('converts between plain offsets and Y.Text indices around embeds', () => {
    expect(plainToYIndex([], 5)).toBe(5);
    expect(plainToYIndex([2], 1)).toBe(1);
    expect(plainToYIndex([2], 2)).toBe(3);
    expect(plainToYIndex([2, 4], 3)).toBe(5);
    expect(yIndexToPlain([2], 3)).toBe(2);
    expect(yIndexToPlain([2, 4], 5)).toBe(3);
    expect(yIndexToPlain([], 7)).toBe(7);
  });
});

describe('the type cycle', () => {
  it('is the numbered styles, in the order of their numbers, and wraps', () => {
    const template = host.model.template();
    const cycle = cycleStyles(template);
    expect(cycle.map(s => s.shortcut)).toEqual(
      [...cycle.map(s => s.shortcut)].sort((a, b) => Number(a) - Number(b))
    );
    const first = cycle[0]!;
    const last = cycle[cycle.length - 1]!;
    expect(nextStyle(template, String(first.id), 'forward')!.id).toBe(
      cycle[1]!.id
    );
    expect(nextStyle(template, String(last.id), 'forward')!.id).toBe(first.id);
    expect(nextStyle(template, String(first.id), 'back')!.id).toBe(last.id);
  });
});

describe('a parenthetical and its parentheses', () => {
  it('an empty line that becomes a parenthetical gets "()"; one that holds only "()" loses it', () => {
    const empty = ids()[7]!;
    const into = styleChange(host.model, [empty], 'st_parenthetical');
    expect(host.execute(into.commands).ok).toBe(true);
    expect(host.model.element(empty as never)!.text.plain).toBe(EMPTY_PARENS);
    expect(into.carets.get(empty)).toEqual({ elementId: empty, offset: 1 });
    expect(
      beforeClosingParen(host.model, { elementId: empty, offset: 1 })
    ).toBe(true);
    const out = styleChange(host.model, [empty], 'st_action');
    expect(host.execute(out.commands).ok).toBe(true);
    expect(host.model.element(empty as never)!.text.plain).toBe('');
  });

  it('text the writer typed is never wrapped or stripped', () => {
    const action = ids()[1]!;
    const change = styleChange(host.model, [action], 'st_parenthetical');
    host.execute(change.commands);
    expect(host.model.element(action as never)!.text.plain).toBe(
      'Adam enters.'
    );
    expect(stylesOf()[1]).toBe('st_parenthetical');
  });
});

describe('character names', () => {
  it('knows the characters of the script, once each, without their extensions', () => {
    expect(knownCueNames(host.model)).toEqual(['ADAM', 'ANKER']);
    expect(knownCueNames(host.model, ids()[2])).toEqual(['ANKER']);
  });

  it('matches what is typed so far', () => {
    const names = ['ADAM', 'ANKER', 'BEA'];
    expect(matchCueNames(names, 'a').names).toEqual(['ADAM', 'ANKER']);
    expect(matchCueNames(names, 'an').names).toEqual(['ANKER']);
    expect(matchCueNames(names, 'z').names).toEqual([]);
  });
});

describe('spelling policy', () => {
  it('checks descriptive text, not names or production identifiers', () => {
    expect(defaultSpellingPolicy.script('action')).toBe(true);
    expect(defaultSpellingPolicy.script('dialogue')).toBe(true);
    expect(defaultSpellingPolicy.script('character')).toBe(false);
    expect(defaultSpellingPolicy.entityName('character')).toBe(false);
    expect(defaultSpellingPolicy.entityName('location')).toBe(true);
  });
});

describe('clipboard payload', () => {
  const collect = () =>
    collectSelection(host.model, at(2, 0), at(4, 'Hello.'.length));

  it('collects the selected elements with their types, cut to the selection', () => {
    expect(collect()).toEqual([
      { style: 'st_character', role: 'character', text: 'Adam' },
      { style: 'st_parenthetical', role: 'parenthetical', text: '(quietly)' },
      { style: 'st_dialogue', role: 'dialogue', text: 'Hello.' },
    ]);
    expect(
      collectSelection(host.model, at(1, 5), at(1, 11)).map(e => e.text)
    ).toEqual(['enters']);
    expect(collectSelection(host.model, at(4), at(2))).toEqual([]);
  });

  it('plain text separates elements with a blank line, except inside a speech; capitals as shown', () => {
    const elements = [
      { style: 'st_action', role: 'action' as const, text: 'A door.' },
      ...collect(),
    ];
    const caps = (style: string) => style === 'st_character';
    expect(toPlainText(elements, caps)).toBe(
      'A door.\n\nADAM\n(quietly)\nHello.'
    );
  });

  it('survives a clipboard that keeps only the html flavour', () => {
    const payload: ClipPayload = { v: 1, elements: collect() };
    const html = toHtml(payload, 'ADAM\n(quietly)\nHello. <"&>');
    expect(html).toContain(WUI_HTML_ATTR);
    expect(readPayload(null, html)).toEqual(payload);
    expect(readPayload(JSON.stringify(payload))).toEqual(payload);
    expect(readPayload(null, '<p>from somewhere else</p>')).toBeNull();
    expect(readPayload('not json', null)).toBeNull();
    expect(parseClipPayload('{"v":2,"elements":[]}')).toBeNull();
    expect(parseClipPayload('{"v":1,"elements":[]}')).toBeNull();
  });

  it('a pasted element keeps its own style when this template has it, else the style for its role', () => {
    const styles = host.model.template().styles;
    expect(
      String(styleFor(styles, { style: 'st_dialogue', text: '' }).id)
    ).toBe('st_dialogue');
    expect(
      String(
        styleFor(styles, { style: 'st_elsewhere', role: 'character', text: '' })
          .id
      )
    ).toBe('st_character');
    expect(String(styleForRole(styles, 'transition').id)).toBe('st_transition');
  });
});

describe('paste classification', () => {
  it('classifies a scene heading, a cue, a parenthetical and dialogue', () => {
    expect(
      classifyPastedText('INT. HOUSE - DAY\n\nMAYA\n(tired)\nNot again.')
    ).toEqual(['sceneHeading', 'character', 'parenthetical', 'dialogue']);
  });

  it('an all-caps line ending in a period is action, not a cue', () => {
    expect(classifyPastedText('THE DOOR SLAMS.')).toEqual(['action']);
  });
});

describe('wuiDebug', () => {
  it('is inert unless the page opts in', () => {
    const scope = globalThis as { __wuiDebug?: unknown[] };
    wuiDebug('exec', { a: 1 });
    scope.__wuiDebug = [];
    wuiDebug('exec', { a: 1 });
    expect(scope.__wuiDebug).toHaveLength(1);
    expect(scope.__wuiDebug[0]).toMatchObject({ kind: 'exec', a: 1 });
    delete scope.__wuiDebug;
  });
});
