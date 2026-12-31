// `ScriptEditor` and `PageView` as React Native runs them: the shared
// components with `UI_PLATFORM` off the web, over the native side of the
// editor's leaf (`EditorSurface`) and stand-ins for React Native's
// primitives that record what they are given. The contract's components
// (`Box`, `Text`, `ScrollArea`) are the web's here: what is checked is what
// the shared code hands them.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PageView,
  ScriptEditor,
  getSelectionStore,
  type PageViewProps,
} from '../src';
import { createMemoryHost, type MemoryHost } from './memory-host';
import { renderWithHost } from './render';

vi.mock('@sudobility/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@sudobility/ui')>()),
  UI_PLATFORM: 'ios',
}));
vi.mock(
  '../src/platform/EditorSurface',
  () => import('../src/platform/EditorSurface.native')
);
/** The props of every mounted native `TextInput` and `Pressable`, in document order. */
const mounted = vi.hoisted(() => ({
  inputs: [] as any[],
  pressables: [] as any[],
}));

vi.mock('react-native', () => {
  const flat = (style: any): any =>
    Array.isArray(style)
      ? Object.assign({}, ...style.map(flat))
      : (style ?? {});
  const box =
    (kind: string) =>
    ({
      children,
      style,
      contentContainerStyle,
      className,
      testID,
      onLayout,
    }: any) => (
      <div
        // The layout handler, for a test to lay the view out.
        ref={el => {
          if (el) (el as any).onLayout = onLayout;
        }}
        data-rn={kind}
        data-testid={testID}
        className={className}
        data-style={JSON.stringify(flat(style))}
        data-content-style={
          contentContainerStyle
            ? JSON.stringify(flat(contentContainerStyle))
            : undefined
        }
      >
        {children}
      </div>
    );
  return {
    StyleSheet: { create: (styles: any) => styles },
    View: box('View'),
    ScrollView: box('ScrollView'),
    Text: ({ children, className, style }: any) => (
      <span
        data-rn='Text'
        className={className}
        data-style={JSON.stringify(flat(style))}
      >
        {children}
      </span>
    ),
    Pressable: (props: any) => {
      mounted.pressables.push(props);
      return (
        <div data-rn='Pressable' data-style={JSON.stringify(flat(props.style))}>
          {props.children}
        </div>
      );
    },
    TextInput: (props: any) => {
      mounted.inputs.push(props);
      return (
        <textarea
          ref={el => {
            if (el) (el as any).input = props;
          }}
          data-rn='TextInput'
          className={props.className}
          data-style={JSON.stringify(flat(props.style))}
          data-selection={
            props.selection ? JSON.stringify(props.selection) : undefined
          }
          placeholder={props.placeholder}
          readOnly
          value={props.value ?? ''}
        />
      );
    },
  };
});

let host: MemoryHost;
afterEach(() => {
  cleanup();
  host?.dispose();
});

/** The inputs of the latest render (the stand-in records every render). */
function inputs(container: HTMLElement) {
  const count = container.querySelectorAll('[data-rn="TextInput"]').length;
  return mounted.inputs.slice(mounted.inputs.length - count);
}
const styleOf = (el: Element) => JSON.parse(el.getAttribute('data-style')!);
const run = (id: string, params: unknown) =>
  act(() => void host.execute([{ id, params }]));
const texts = () => host.model.elements().map(e => e.text.plain);

const SEED = [
  { style: 'st_scene_heading', text: 'int. lab - day' },
  { style: 'st_action', text: 'Dust floats in the light.' },
  { style: 'st_character', text: 'Maya' },
  { style: 'st_dialogue', text: 'Hold the door.' },
  { style: 'st_character', text: 'Maya' },
  { style: 'st_dialogue', text: 'Please.' },
];

function mount(props: Partial<Parameters<typeof ScriptEditor>[0]> = {}) {
  mounted.inputs.length = 0;
  return renderWithHost(<ScriptEditor host={host} {...props} />);
}

describe('ScriptEditor on React Native', () => {
  it('is one input per element in the template geometry, in dp; nothing of the web surface', () => {
    host = createMemoryHost({ seed: SEED });
    const r = mount({ className: 'min-h-0', pxPerIn: 100 });
    const fields = [
      ...r.container.querySelectorAll<HTMLTextAreaElement>(
        '[data-rn="TextInput"]'
      ),
    ];
    expect(fields.map(f => f.value)).toEqual(SEED.map(s => s.text));
    expect(r.container.innerHTML).not.toContain('wui-');
    expect(r.container.querySelector('[contenteditable]')).toBeNull();
    // The outer box takes the caller's classes over its own; the scroller carries the test id.
    expect(r.container.firstElementChild!.className).toContain('min-h-0');
    expect(r.container.firstElementChild!.className).toContain('flex-1');
    expect(r.getByTestId('script-editor').getAttribute('data-rn')).toBe(
      'ScrollView'
    );
    // The page: the text column (6 in) at 100 dp an inch.
    const page = r.getByTestId('script-editor').firstElementChild!;
    expect(styleOf(page).width).toBe(600);
    // A dialogue block: the same inches the web sets in CSS, here in dp; 12 pt is a sixth of an inch.
    const dialogue = fields[3]!;
    const block = dialogue.closest('.flex-row')!;
    expect(styleOf(block).marginLeft).toBe(100);
    expect(styleOf(block).marginRight).toBe(150);
    expect(styleOf(dialogue).fontSize).toBeCloseTo(100 / 6);
    expect(styleOf(dialogue).fontFamily).toBe('Courier Prime');
    expect(styleOf(fields[0]!).textTransform).toBe('uppercase');
    // The theme's ink and placeholder, as classes.
    expect(dialogue.className).toBe(
      'text-foreground placeholder:text-muted-foreground'
    );
  });

  it('draws the scene number in a gutter and the continued mark after a repeated cue', () => {
    host = createMemoryHost({ seed: SEED });
    const r = mount();
    expect(r.container.querySelector('.text-muted-foreground')).toBeNull();
    run('template.setSceneNumbering', { mode: 'both' });
    const number = r.container.querySelector('.text-muted-foreground')!;
    expect(number.textContent).toBe('1');
    expect(number.parentElement!.className).toBe('w-[44px] pr-[6px]');
    // The gutter sits in the heading's row, before its input.
    const row = number.closest('.flex-row')!;
    expect(row.querySelector('textarea')!.value).toBe('int. lab - day');
    const contd = [
      ...r.container.querySelectorAll('span.text-foreground.opacity-70'),
    ];
    expect(contd.map(c => c.textContent)).toEqual([" (CONT'D)"]);
    expect(
      contd[0]!.closest('.flex-row')!.querySelector('textarea')!.value
    ).toBe('Maya');
    expect(styleOf(contd[0]!).fontFamily).toBe('Courier Prime');
  });

  it('typing, return, backspace at the start and tab go to the document as commands', () => {
    host = createMemoryHost({ seed: SEED.slice(0, 2) });
    const r = mount();
    const second = String(host.model.elements()[1]!.id);
    act(() =>
      inputs(r.container)[1].onChangeText('Dust floats in the cold light.')
    );
    expect(texts()[1]).toBe('Dust floats in the cold light.');
    act(() =>
      inputs(r.container)[1].onSelectionChange({
        nativeEvent: { selection: { start: 4, end: 4 } },
      })
    );
    expect(getSelectionStore(host).get()?.head).toEqual({
      elementId: second,
      offset: 4,
    });
    // Return arrives as a newline in the text: the element is split there.
    act(() =>
      inputs(r.container)[1].onChangeText('Dust\n floats in the cold light.')
    );
    expect(texts()).toEqual([
      'int. lab - day',
      'Dust',
      ' floats in the cold light.',
    ]);
    // The caret is placed in the new element once, through its controlled selection.
    const placed = r.container.querySelectorAll('[data-selection]');
    expect(placed).toHaveLength(1);
    expect((placed[0] as HTMLTextAreaElement).value).toBe(
      ' floats in the cold light.'
    );
    expect(placed[0]!.getAttribute('data-selection')).toBe(
      '{"start":0,"end":0}'
    );
    // Backspace at offset 0 joins the element with the one before it.
    act(() =>
      inputs(r.container)[2].onKeyPress({ nativeEvent: { key: 'Backspace' } })
    );
    expect(texts()).toEqual([
      'int. lab - day',
      'Dust floats in the cold light.',
    ]);
    // Tab changes the type of the element at the caret.
    const before = String(host.model.elements()[1]!.style);
    act(() => inputs(r.container)[1].onFocus());
    act(() =>
      inputs(r.container)[1].onKeyPress({ nativeEvent: { key: 'Tab' } })
    );
    expect(String(host.model.elements()[1]!.style)).not.toBe(before);
  });

  it('a sibling can reveal a range and set the type through the selection store', () => {
    host = createMemoryHost({ seed: SEED.slice(0, 2) });
    const r = mount();
    const id = String(host.model.elements()[1]!.id);
    const store = getSelectionStore(host);
    act(() =>
      store.reveal!({ elementId: id, offset: 2 }, { elementId: id, offset: 6 })
    );
    expect(
      r.container
        .querySelector('[data-selection]')!
        .getAttribute('data-selection')
    ).toBe('{"start":2,"end":6}');
    expect(store.get()?.head.offset).toBe(6);
    act(() => void store.applyStyle!('st_character'));
    expect(String(host.model.elements()[1]!.style)).toBe('st_character');
    r.unmount();
    expect(store.reveal).toBeNull();
    expect(store.applyStyle).toBeNull();
    expect(store.focusEditor).toBeNull();
  });

  it('read-only: the inputs are not editable and a change is ignored', () => {
    host = createMemoryHost({ seed: SEED.slice(0, 2) });
    const r = mount({ readOnly: true });
    const fields = inputs(r.container);
    expect(fields.every(f => f.editable === false)).toBe(true);
    expect(fields.every(f => f.spellCheck === false)).toBe(true);
    act(() => fields[0].onChangeText('changed'));
    expect(texts()[0]).toBe('int. lab - day');
  });

  it('an empty document is one bare input with the placeholder; typing creates the first element', () => {
    host = createMemoryHost({ seed: [] });
    const r = mount({ pxPerIn: 72 });
    const fields = inputs(r.container);
    expect(fields).toHaveLength(1);
    expect(fields[0].placeholder).toBe('Start writing…');
    expect(fields[0].value).toBeUndefined();
    expect(styleOf(r.container.querySelector('textarea')!).fontSize).toBe(12);
    act(() => fields[0].onChangeText('F'));
    expect(texts()).toEqual(['F']);
    expect(inputs(r.container)[0].value).toBe('F');
  });
});

describe('PageView on React Native', () => {
  const el = 'e1';
  const text = {
    text: 'Dust floats in the light.',
    x: 1371600,
    width: 2286000,
    sizeEmu: 152400,
    faceId: 'courier-prime:bold',
    synthBold: false,
    synthItalic: false,
    style: { underline: 'none', strike: false },
  };
  const line = {
    kind: 'text',
    elementId: el,
    lineIndexInElement: 0,
    x: 1371600,
    y: 914400,
    width: 5486400,
    pitch: 152400,
    sourceStart: 10,
    sourceEnd: 35,
    runs: [text],
    revisionMark: { text: '*', x: 6858000, color: 'blue', setId: 'r1' },
  };
  const more = { ...line, kind: 'more', revisionMark: undefined };
  const layout = (over: object = {}) =>
    ({
      status: 'ready',
      error: null,
      layout: {
        pageSize: { width: 7772400, height: 10058400 },
        titlePages: [],
        pages: [
          {
            index: 0,
            number: 1,
            kind: 'body',
            pageColor: 'pink',
            decorations: [],
            lines: [line, more],
          },
        ],
      },
      ...over,
    }) as unknown as NonNullable<PageViewProps['layout']>;

  it('draws a sheet of the theme paper at its size in dp, each line and run positioned', () => {
    host = createMemoryHost();
    const onRequestEdit = vi.fn();
    const r = renderWithHost(
      <PageView
        host={host}
        layout={layout()}
        pxPerIn={50}
        className='min-h-0'
        onRequestEdit={onRequestEdit}
      />
    );
    expect(r.container.innerHTML).not.toContain('wui-');
    expect(r.container.firstElementChild!.className).toContain('min-h-0');
    // The desk: the muted ground under the sheets.
    expect(r.getByTestId('page-view')).toHaveClass('bg-muted');
    const sheet = r.container.querySelector<HTMLElement>('.bg-card')!;
    expect(sheet.style.width).toBe('425px');
    expect(sheet.style.height).toBe('550px');
    // The revision band, in the set's own colour.
    expect((sheet.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'pink'
    );
    // The pressable line and the static (generated) one, which takes no touch.
    const lines = [
      ...sheet.querySelectorAll<HTMLElement>(
        ':scope > .absolute:not([data-testid="rev-band"])'
      ),
    ];
    expect(lines).toHaveLength(2);
    const pressed = lines.find(l => !l.matches('.pointer-events-none'))!;
    expect(lines.filter(l => l.matches('.pointer-events-none'))).toHaveLength(
      1
    );
    expect(pressed.style.left).toBe('75px');
    expect(pressed.style.top).toBe('50px');
    expect(pressed.style.width).toBe('300px');
    const [runText, mark] = [...pressed.querySelectorAll('span')];
    expect(runText!.textContent).toBe('Dust floats in the light.');
    expect(runText!.className).toBe('text-card-foreground');
    expect(runText!.style.position).toBe('absolute');
    expect(runText!.style.left).toBe('0px');
    expect(runText!.style.top).toBe('0px');
    expect(runText!.style.fontWeight).toBe('bold');
    expect(runText!.style.fontFamily).toBe('"Courier Prime"');
    expect(parseFloat(runText!.style.fontSize)).toBeCloseTo(50 / 6);
    expect(mark!.textContent).toBe('*');
    expect(mark).toHaveAttribute('data-testid', 'rev-mark');
    expect(mark!.style.position).toBe('absolute');
    expect(mark!.style.left).toBe('300px');
    expect(mark!.style.color).toBe('blue');
    // A press: 25 characters over 2.5 in at 50 dp an inch are 5 dp each.
    // (No layout in jsdom: the line has no measured width, so the scale is `pxPerIn`.)
    for (const clientX of [0, 21, 9999]) fireEvent.click(pressed, { clientX });
    expect(onRequestEdit.mock.calls).toEqual([
      [el, 10],
      [el, 14],
      [el, 35],
    ]);
    // Measured, the scale is the line's drawn width over its width in inches (here zoomed to 100 dp an inch).
    pressed.getBoundingClientRect = () =>
      ({ left: 10, top: 0, width: 600, height: 20 }) as DOMRect;
    fireEvent.click(pressed, { clientX: 10 + 42 });
    expect(onRequestEdit).toHaveBeenLastCalledWith(el, 14);
  });

  it('says it is laying out, and reports an error, in the host texts and the muted ink', () => {
    host = createMemoryHost();
    const r = renderWithHost(
      <PageView
        host={host}
        layout={layout({ status: 'loading', layout: null })}
      />
    );
    const note = r.getByText('Laying out pages…');
    expect(note).toHaveClass('p-[16px]', 'text-muted-foreground');
    r.rerender(
      <PageView
        host={host}
        layout={layout({
          status: 'error',
          layout: null,
          error: new Error('no fonts'),
        })}
      />
    );
    expect(r.container.textContent).toContain('no fonts');
  });
});

describe('the overlays on React Native: geometry from onLayout and the selection offset', () => {
  const CAST = [
    { style: 'st_scene_heading', text: 'int. lab - day' },
    { style: 'st_action', text: 'Dust floats in the light.' },
    { style: 'st_character', text: 'adam' },
    { style: 'st_dialogue', text: 'Hold the door.' },
    { style: 'st_character', text: 'ANKER (V.O.)' },
    { style: 'st_dialogue', text: 'Please.' },
    { style: 'st_character', text: 'a' },
  ];
  const ids = () => host.model.elements().map(e => String(e.id));
  const fields = (root: HTMLElement) => [
    ...root.querySelectorAll<HTMLTextAreaElement>('[data-rn="TextInput"]'),
  ];
  const input = (el: Element) => (el as any).input;
  const tick = () =>
    act(async () => {
      await new Promise(done => setTimeout(done, 5));
    });

  /**
   * Lays the editor out as React Native would report it: the page column at
   * (30, 12) in the scrolled content, element `i` a block at y = 100 i, as
   * wide as its margins leave of the 600 dp column (100 dp an inch), its
   * input filling the block.
   */
  async function layOut(root: HTMLElement) {
    const page = root.querySelector('[data-testid="script-editor"]')!
      .firstElementChild as any;
    act(() =>
      page.onLayout({
        nativeEvent: { layout: { x: 30, y: 12, width: 600, height: 900 } },
      })
    );
    fields(root).forEach((field, i) => {
      const block = field.closest('.flex-row') as any;
      const st = JSON.parse(block.getAttribute('data-style'));
      const x = st.marginLeft ?? 0;
      const width = 600 - x - (st.marginRight ?? 0);
      act(() => {
        block.onLayout({
          nativeEvent: { layout: { x, y: 100 * i, width, height: 20 } },
        });
        input(field).onLayout({
          nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } },
        });
      });
    });
    await tick();
  }
  const caret = (field: Element, offset: number) =>
    act(() => {
      input(field).onFocus();
      input(field).onSelectionChange({
        nativeEvent: { selection: { start: offset, end: offset } },
      });
    });

  it('markers sit at the top of their element; a press opens the thread or the thumbnail', async () => {
    host = createMemoryHost({ seed: CAST });
    const all = ids();
    host.execute(
      [
        {
          id: 'note.add',
          params: { anchor: { kind: 'element', elementId: all[3] }, body: 'x' },
        },
      ] as never,
      { kind: 'local-command' }
    );
    const onOpenComments = vi.fn();
    const onOpenSceneThumbnail = vi.fn();
    const r = mount({
      pxPerIn: 100,
      onOpenComments,
      onOpenSceneThumbnail,
      sceneThumbnails: new Map([[all[0]!, { src: 'https://x.test/a.png' }]]),
    });
    // Nothing is drawn before the elements are laid out.
    expect(r.queryByTestId('comment-marker')).toBeNull();
    expect(r.queryByTestId('storyboard-marker')).toBeNull();
    await layOut(r.container);
    const marker = r.getByTestId('comment-marker');
    expect(marker.textContent).toBe('1');
    expect(marker.style.top).toBe('312px'); // the page's 12 + the block's 300
    marker.click();
    expect(onOpenComments).toHaveBeenCalledWith(all[3]);
    const thumb = r.getByTestId('storyboard-marker');
    expect(thumb.style.top).toBe('12px');
    thumb.click();
    expect(onOpenSceneThumbnail).toHaveBeenCalledWith(all[0]);
    // The overlays are in the scrolled content, beside the page, and carry nothing of the web's.
    expect(marker.parentElement).toBe(r.getByTestId('script-editor'));
    expect(r.container.innerHTML).not.toContain('wui-');
  });

  it("a collaborator's caret is placed from the offset: ten characters an inch in Courier, inside the block's margins", async () => {
    host = createMemoryHost({ seed: CAST });
    const all = ids();
    const r = mount({ pxPerIn: 100 });
    await layOut(r.container);
    act(() =>
      host.setRemoteCursors([
        {
          clientId: 7,
          user: { id: 'u', name: 'Sam', color: 'rgb(225, 29, 72)' },
          cursor: {
            anchor: { elementId: all[1]!, offset: 4 },
            head: { elementId: all[1]!, offset: 4 },
          },
        },
        {
          clientId: 8,
          user: { id: 'v', name: 'Ann', color: 'rgb(1, 2, 3)' },
          cursor: {
            anchor: { elementId: all[3]!, offset: 2 },
            head: { elementId: all[3]!, offset: 2 },
          },
        },
      ])
    );
    const [sam, ann] = r.getAllByTestId('remote-caret');
    expect(sam!.textContent).toBe('Sam');
    // Action: no margins. 30 (page) + 4 characters of 10 dp; one line of a sixth of an inch.
    expect(sam!.style.left).toBe('70px');
    expect(sam!.style.top).toBe('112px');
    expect(parseFloat(sam!.style.height)).toBeCloseTo(100 / 6);
    // Dialogue: an inch of left margin.
    expect(ann!.style.left).toBe('150px');
    expect(ann!.style.top).toBe('312px');
  });

  it('publishes the local selection to collaborators, as the web does', async () => {
    host = createMemoryHost({ seed: CAST });
    const r = mount();
    caret(fields(r.container)[3]!, 5);
    expect(host.lastCursor).toEqual({
      anchor: { elementId: ids()[3], offset: 5 },
      head: { elementId: ids()[3], offset: 5 },
    });
  });

  it('the list of names opens under a cue being typed; a press takes a name; return takes the highlighted one and goes on', async () => {
    host = createMemoryHost({ seed: CAST });
    const r = mount({ pxPerIn: 100 });
    await layOut(r.container);
    expect(r.queryByTestId('cue-complete')).toBeNull();
    const cue = () => fields(r.container)[6]!;
    caret(cue(), 1);
    const list = r.getByTestId('cue-complete');
    expect(r.getAllByTestId('cue-option').map(o => o.textContent)).toEqual([
      'ADAM',
      'ANKER',
    ]);
    // Under the start of the cue: the page's 30 + the cue's margin, one line below its top.
    const margin = JSON.parse(
      cue().closest('.flex-row')!.getAttribute('data-style')!
    ).marginLeft;
    expect(list.style.left).toBe(`${30 + margin}px`);
    expect(list.style.top).toBe(`${Math.round(12 + 600 + 100 / 6)}px`);
    expect(r.queryByTestId('type-hint')).toBeNull(); // the list takes the hint's place
    // A press takes the name; the caret stays in the cue, at its end.
    act(() => r.getAllByTestId('cue-option')[1]!.click());
    expect(texts()[6]).toBe('ANKER');
    expect(host.model.elementCount()).toBe(CAST.length);
    expect(cue().getAttribute('data-selection')).toBe(
      JSON.stringify({ start: 5, end: 5 })
    );
    // Type again, then return: the highlighted name is taken and the next line (the dialogue) begins.
    act(() => input(cue()).onChangeText('ANKERa'));
    act(() => input(cue()).onChangeText('a'));
    caret(cue(), 1);
    expect(r.getByTestId('cue-complete')).toBeTruthy();
    act(() => input(cue()).onChangeText('a\n'));
    expect(texts()[6]).toBe('ADAM');
    expect(host.model.elementCount()).toBe(CAST.length + 1);
    expect(String(host.model.elementAt(7).style)).toBe('st_dialogue');
    expect(r.queryByTestId('cue-complete')).toBeNull();
  });

  it('the type hint shows on an empty line under the caret, after a type change, and not when switched off', async () => {
    host = createMemoryHost({
      seed: [...CAST, { style: 'st_action', text: '' }],
    });
    const r = mount({ pxPerIn: 100 });
    await layOut(r.container);
    expect(r.queryByTestId('type-hint')).toBeNull(); // no input has the keyboard
    const last = fields(r.container)[7]!;
    caret(last, 0);
    const hint = r.getByTestId('type-hint');
    expect(hint.textContent).toBe('ActionTab to change');
    expect(hint.style.left).toBe('30px');
    expect(hint.style.top).toBe(`${Math.round(12 + 700 + 100 / 6)}px`);
    // A line with text: nothing, until its type is changed from the keyboard.
    const action = fields(r.container)[1]!;
    caret(action, 4);
    expect(r.queryByTestId('type-hint')).toBeNull();
    act(() => input(action).onKeyPress({ nativeEvent: { key: 'Tab' } }));
    expect(r.getByTestId('type-hint').textContent).not.toContain('Action');
    // The keyboard leaves: the hint goes.
    act(() => input(fields(r.container)[1]!).onBlur());
    expect(r.queryByTestId('type-hint')).toBeNull();
    r.unmount();
    const off = mount({ pxPerIn: 100, typeHint: false });
    await layOut(off.container);
    caret(fields(off.container)[7]!, 0);
    expect(off.queryByTestId('type-hint')).toBeNull();
  });
});
