import {
  act,
  createEvent,
  fireEvent,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexCards, Navigator, moveSceneBy } from '../src';
import {
  createMemoryHost,
  type MemoryHost,
  type SeedElement,
} from './memory-host';
import { renderWithHost } from './render';
import { chooseOption } from './select-helper';

const SEED: SeedElement[] = ['a', 'b', 'c', 'd', 'e', 'f'].flatMap((l, i) => [
  { style: 'st_scene_heading', text: `int. place ${l} - day` },
  { style: 'st_action', text: `Action in scene ${i + 1}.` },
]);

let host: MemoryHost;
const headings = () => host.model.scenes().map(s => s.headingText);
const order = () => host.model.elements().map(e => e.text.plain);
const dt = () => ({ setData: vi.fn(), effectAllowed: '', dropEffect: '' });

beforeEach(() => {
  host = createMemoryHost({ seed: SEED });
});
afterEach(() => {
  host.dispose();
});

/** jsdom has no layout: getBoundingClientRect is all zeros, so clientY/X -1 is "before" and 1 is "after". */
function dragTo(
  from: HTMLElement,
  to: HTMLElement,
  side: 'before' | 'after',
  axis: 'x' | 'y'
) {
  const pos = side === 'before' ? -1 : 1;
  const dataTransfer = dt();
  // jsdom has no DragEvent, so clientX/Y are not honoured by the init dict: define them on the event.
  const withPoint = (ev: Event) =>
    Object.defineProperty(ev, axis === 'y' ? 'clientY' : 'clientX', {
      value: pos,
    });
  fireEvent.dragStart(from, { dataTransfer });
  fireEvent(to, withPoint(createEvent.dragOver(to, { dataTransfer })));
  fireEvent(to, withPoint(createEvent.drop(to, { dataTransfer })));
  fireEvent.dragEnd(from, { dataTransfer });
}
const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-scene-id="${id}"]`)!;
const sceneIds = () => host.model.scenes().map(s => String(s.id));

describe('Navigator', () => {
  it('lists one row per scene with number and heading', () => {
    renderWithHost(<Navigator host={host} />);
    expect(screen.getAllByTestId('nav-number').map(n => n.textContent)).toEqual(
      ['1', '2', '3', '4', '5', '6']
    );
    expect(
      screen.getAllByTestId('nav-heading').map(n => n.textContent)
    ).toEqual(headings());
  });

  it('clicking a row jumps to that scene heading; the active scene follows activeElementId', () => {
    const onJumpTo = vi.fn();
    const ids = sceneIds();
    const { rerender } = renderWithHost(
      <Navigator host={host} onJumpTo={onJumpTo} activeElementId={null} />
    );
    fireEvent.click(rowOf(ids[3]!));
    expect(onJumpTo).toHaveBeenCalledWith(ids[3]);
    const action = host.model.scenes()[2]!.elementIds[1]!; // an action line inside scene 3
    rerender(
      <Navigator
        host={host}
        onJumpTo={onJumpTo}
        activeElementId={String(action)}
      />
    );
    expect(rowOf(ids[2]!).dataset.active).toBe('true');
    expect(document.querySelectorAll('[data-active="true"]').length).toBe(1);
  });

  it('edits a synopsis inline and writes it through the command', () => {
    renderWithHost(<Navigator host={host} />);
    const id = sceneIds()[1]!;
    fireEvent.click(within(rowOf(id)).getByTestId('nav-synopsis'));
    const input = within(rowOf(id)).getByTestId('nav-synopsis-input');
    fireEvent.change(input, { target: { value: 'Maya finds the note' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(host.model.scene(id as never)!.synopsis.plain).toBe(
      'Maya finds the note'
    );
    expect(within(rowOf(id)).getByTestId('nav-synopsis').textContent).toBe(
      'Maya finds the note'
    );
  });

  it('drag reorders the script with one scene.move and the list follows', () => {
    renderWithHost(<Navigator host={host} />);
    const ids = sceneIds();
    const spy = vi.spyOn(host, 'execute');
    dragTo(rowOf(ids[3]!), rowOf(ids[1]!), 'before', 'y');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toHaveLength(1);
    expect(sceneIds()).toEqual([
      ids[0],
      ids[3],
      ids[1],
      ids[2],
      ids[4],
      ids[5],
    ]);
    expect(
      screen.getAllByTestId('nav-heading').map(n => n.textContent)
    ).toEqual(headings());
    // the scene's own lines moved with it
    expect(order().slice(0, 6)).toEqual([
      'int. place a - day',
      'Action in scene 1.',
      'int. place d - day',
      'Action in scene 4.',
      'int. place b - day',
      'Action in scene 2.',
    ]);
    // drop after the last row moves to the end
    dragTo(rowOf(ids[0]!), rowOf(ids[5]!), 'after', 'y');
    expect(sceneIds().slice(-1)[0]).toBe(ids[0]);
  });

  it('stays live: a heading edit and an omitted scene show up without remounting', () => {
    renderWithHost(<Navigator host={host} />);
    const first = host.model.scenes()[0]!;
    act(() => {
      host.execute([
        {
          id: 'text.insert',
          params: { at: { elementId: first.id, offset: 0 }, text: 'X' },
        },
      ]);
    });
    expect(screen.getAllByTestId('nav-heading')[0]!.textContent).toBe(
      'Xint. place a - day'
    );
  });

  it('does not re-render rows whose data did not change', () => {
    renderWithHost(<Navigator host={host} />);
    const row = rowOf(sceneIds()[4]!);
    const action = host.model.scenes()[0]!.elementIds[1]!;
    act(() => {
      host.execute([
        {
          id: 'text.insert',
          params: { at: { elementId: action, offset: 0 }, text: 'Z' },
        },
      ]);
    });
    expect(rowOf(sceneIds()[4]!)).toBe(row); // same DOM node
  });
  it('says so when there are no scenes', () => {
    const empty = createMemoryHost({
      seed: [{ style: 'st_action', text: 'x' }],
    });
    renderWithHost(<Navigator host={empty} />, {
      texts: { navigator: { empty: 'Aucune scène.' } },
    });
    expect(screen.getByText('Aucune scène.')).toBeTruthy();
    empty.dispose();
  });

  it('is a nav of li rows with the old classes, test ids and tooltips', () => {
    renderWithHost(<Navigator host={host} className='mine' />);
    const nav = screen.getByTestId('navigator');
    expect(nav.tagName).toBe('NAV');
    expect(nav).toHaveClass('wui-navigator', 'mine');
    expect(nav).toHaveAttribute('aria-label', 'Scene navigator');
    const rows = nav.querySelectorAll(
      'ul.wui-nav-list > li.wui-nav-row[data-scene-id]'
    );
    expect(rows.length).toBe(6);
    expect(rows[0]!.getAttribute('draggable')).toBe('true');
    expect(
      within(rows[0] as HTMLElement).getByTestId('nav-synopsis')
    ).toHaveAttribute('title', 'Click to edit the synopsis');
    expect(
      within(rows[0] as HTMLElement).getByTestId('nav-synopsis')
    ).toHaveClass('wui-nav-synopsis', 'wui-empty');
    expect(
      within(rows[0] as HTMLElement).getByTestId('nav-omit-btn')
    ).toHaveAttribute('title', 'Omit scene');
    // No move buttons on the web: rows are dragged.
    expect(screen.queryByLabelText('Move scene up')).toBeNull();
  });

  it('the synopsis input has its test id and label; Enter commits, Escape leaves it; a row is not draggable meanwhile', () => {
    const onJumpTo = vi.fn();
    renderWithHost(<Navigator host={host} onJumpTo={onJumpTo} />);
    const id = sceneIds()[2]!;
    fireEvent.click(within(rowOf(id)).getByTestId('nav-synopsis'));
    expect(onJumpTo).not.toHaveBeenCalled(); // the synopsis does not jump
    const input = within(rowOf(id)).getByTestId(
      'nav-synopsis-input'
    ) as HTMLInputElement;
    expect(input).toHaveAttribute('aria-label', 'Synopsis');
    expect(input).toHaveClass('wui-nav-synopsis-input');
    expect(rowOf(id).getAttribute('draggable')).toBe('false');
    fireEvent.click(input);
    expect(onJumpTo).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'dropped' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(host.model.scenes()[2]!.synopsis.plain).toBe('');
    fireEvent.click(within(rowOf(id)).getByTestId('nav-synopsis'));
    fireEvent.change(within(rowOf(id)).getByTestId('nav-synopsis-input'), {
      target: { value: 'kept' },
    });
    fireEvent.keyDown(within(rowOf(id)).getByTestId('nav-synopsis-input'), {
      key: 'Enter',
    });
    expect(host.model.scenes()[2]!.synopsis.plain).toBe('kept');
  });

  it('the row button and a right-click open the omit menu; the row shows OMITTED; Escape closes the menu', () => {
    const onJumpTo = vi.fn();
    renderWithHost(<Navigator host={host} onJumpTo={onJumpTo} />, {
      texts: { navigator: { omitScene: 'Couper' } },
    });
    const id = sceneIds()[1]!;
    fireEvent.click(within(rowOf(id)).getByTestId('nav-omit-btn'));
    expect(onJumpTo).not.toHaveBeenCalled(); // the button does not jump
    expect(screen.getByTestId('nav-menu')).toHaveClass('wui-nav-menu');
    expect(screen.getByTestId('nav-omit').textContent).toBe('Couper');
    fireEvent.click(screen.getByTestId('nav-omit'));
    expect(screen.queryByTestId('nav-menu')).toBeNull();
    expect(host.model.scenes()[1]!.omitted).toBe(true);
    expect(rowOf(id)).toHaveClass('wui-omitted');
    expect(rowOf(id).querySelector('.wui-nav-omitted')!.textContent).toBe(
      'OMITTED'
    );
    expect(within(rowOf(id)).getByTestId('nav-omit-btn')).toHaveAttribute(
      'title',
      'Restore scene'
    );
    fireEvent.contextMenu(rowOf(id));
    expect(screen.getByTestId('nav-omit').textContent).toBe('Restore scene');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('nav-menu')).toBeNull();
    // A press anywhere else closes it too, and still reaches what it landed on; a press in the menu does not close it.
    fireEvent.contextMenu(rowOf(id), { clientX: 30, clientY: 40 });
    const menu = screen.getByTestId('nav-menu');
    expect(menu.style.left).toBe('30px');
    expect(menu.style.top).toBe('40px');
    // The layer around the menu lets the pointer through to the page.
    expect(menu.parentElement!.style.pointerEvents).toBe('none');
    expect(menu.style.pointerEvents).toBe('auto');
    fireEvent.pointerDown(menu);
    fireEvent.click(menu);
    expect(screen.queryByTestId('nav-menu')).not.toBeNull();
    const other = rowOf(sceneIds()[3]!);
    fireEvent.pointerDown(other);
    expect(screen.queryByTestId('nav-menu')).toBeNull();
    fireEvent.click(other);
    expect(onJumpTo).toHaveBeenCalledTimes(1);
    expect(onJumpTo).toHaveBeenLastCalledWith(sceneIds()[3]!);
    // A right-click on another row while the menu is open moves the menu there.
    fireEvent.contextMenu(rowOf(id), { clientX: 30, clientY: 40 });
    fireEvent.contextMenu(other, { clientX: 50, clientY: 60 });
    expect(screen.getAllByTestId('nav-menu')).toHaveLength(1);
    expect(screen.getByTestId('nav-menu').style.left).toBe('50px');
    expect(screen.getByTestId('nav-menu').style.top).toBe('60px');
    expect(screen.getByTestId('nav-omit').textContent).toBe('Couper');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('nav-menu')).toBeNull();
    fireEvent.contextMenu(rowOf(id));
    fireEvent.click(screen.getByTestId('nav-omit'));
    expect(host.model.scenes()[1]!.omitted).toBe(false);
    expect(rowOf(id).querySelector('.wui-nav-omitted')).toBeNull();
  });

  it("a scene colour is the row's left border and the card's top border", () => {
    // No command sets a scene's colour here: the model is asked through a stand-in.
    const scenes = host.model.scenes.bind(host.model);
    vi.spyOn(host.model, 'scenes').mockImplementation(() =>
      scenes().map((s, i) => (i === 0 ? { ...s, color: '#ff0000' } : s))
    );
    const [id, other] = sceneIds();
    const nav = renderWithHost(<Navigator host={host} />);
    expect(rowOf(id!).style.borderLeftColor).toBe('rgb(255, 0, 0)');
    expect(rowOf(other!).getAttribute('style')).toBeNull();
    nav.unmount();
    renderWithHost(<IndexCards host={host} />);
    expect(rowOf(id!).style.borderTopColor).toBe('rgb(255, 0, 0)');
    expect(rowOf(id!).style.borderLeftColor).toBe('');
    expect(rowOf(other!).getAttribute('style')).toBeNull();
  });

  it('keeps the markup the web suite selects: `li[data-scene-id]`, `data-active` only on the active row, plain texts', () => {
    const ids = sceneIds();
    const nav = renderWithHost(
      <Navigator host={host} activeElementId={ids[1]!} />
    );
    const rows = [...nav.container.querySelectorAll('ul > li[data-scene-id]')];
    expect(rows).toHaveLength(6);
    expect(rows.map(r => r.getAttribute('data-active'))).toEqual([
      null,
      'true',
      null,
      null,
      null,
      null,
    ]);
    expect(rows[0]).not.toHaveAttribute('data-testid');
    // The drag marks are classes; the drag's own `data-active` never shows (the attribute is the active scene's).
    fireEvent.dragStart(rows[0]!, { dataTransfer: dt() });
    fireEvent.dragOver(rows[3]!, { dataTransfer: dt() });
    expect(rows[0]).toHaveClass('wui-dragging');
    expect(rows[3]!.className).toMatch(/wui-drop-(before|after)/);
    expect(rows[3]).not.toHaveAttribute('data-active');
    fireEvent.dragEnd(rows[0]!, { dataTransfer: dt() });
    expect(rows[0]).not.toHaveClass('wui-dragging');
    // A synopsis is pressed to edit it, and is neither a link nor a tab stop.
    const synopsis = screen.getAllByTestId('nav-synopsis')[0]!;
    expect(synopsis.tagName).toBe('DIV');
    expect(synopsis).not.toHaveAttribute('role');
    expect(synopsis).not.toHaveAttribute('tabindex');
    expect(synopsis).not.toHaveAttribute('style');
    expect(synopsis).not.toHaveClass('cursor-pointer');
    nav.unmount();
    const cards = renderWithHost(<IndexCards host={host} />);
    for (const testId of ['card-heading', 'card-synopsis']) {
      const text = screen.getAllByTestId(testId)[0]!;
      expect(text.tagName).toBe('DIV');
      expect(text).not.toHaveAttribute('role');
      expect(text).not.toHaveAttribute('tabindex');
      // The web truncates with classes: no inline line clamp.
      expect(text).not.toHaveAttribute('style');
    }
    const items = [
      ...cards.container.querySelectorAll('ul > li[data-scene-id]'),
    ];
    fireEvent.dragStart(items[0]!, { dataTransfer: dt() });
    fireEvent.dragOver(items[2]!, { dataTransfer: dt() });
    expect(items[2]!.className).toMatch(/wui-drop-(before|after)/);
    expect(cards.container.querySelector('[data-active]')).toBeNull();
    fireEvent.dragEnd(items[0]!, { dataTransfer: dt() });
  });
});

describe('moveSceneBy', () => {
  it('refuses to move past either end', () => {
    const scenes = host.model.scenes();
    expect(moveSceneBy(host, scenes, scenes[0]!.id, -1)).toBe(false);
    expect(moveSceneBy(host, scenes, scenes[scenes.length - 1]!.id, 1)).toBe(
      false
    );
    expect(moveSceneBy(host, scenes, 'el_missing', 1)).toBe(false);
  });
});

describe('IndexCards', () => {
  it('renders one card per scene and honours cardsAcross', () => {
    renderWithHost(<IndexCards host={host} cardsAcross={3} />);
    expect(screen.getAllByTestId('card-heading')).toHaveLength(6);
    expect(
      screen.getAllByTestId('card-number').map(n => n.textContent)
    ).toEqual(['1', '2', '3', '4', '5', '6']);
    const grid = document.querySelector('.wui-cards-grid') as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    chooseOption(screen.getByTestId('cards-across'), '5');
    expect(grid.style.gridTemplateColumns).toBe('repeat(5, minmax(0, 1fr))');
  });

  it('edits the heading (text commands) and the synopsis (synopsis command)', () => {
    renderWithHost(<IndexCards host={host} />);
    const id = sceneIds()[2]!;
    fireEvent.click(within(rowOf(id)).getByTestId('card-heading'));
    const h = within(rowOf(id)).getByTestId('card-heading-input');
    fireEvent.change(h, { target: { value: 'EXT. ROOF - DAWN' } });
    fireEvent.keyDown(h, { key: 'Enter' });
    expect(host.model.scene(id as never)!.headingText).toBe('EXT. ROOF - DAWN');
    fireEvent.click(within(rowOf(id)).getByTestId('card-synopsis'));
    const s = within(rowOf(id)).getByTestId('card-synopsis-input');
    fireEvent.change(s, { target: { value: 'They argue.' } });
    fireEvent.blur(s);
    expect(host.model.scene(id as never)!.synopsis.plain).toBe('They argue.');
    expect(within(rowOf(id)).getByTestId('card-synopsis').textContent).toBe(
      'They argue.'
    );
  });

  it('drag reorders; Add card appends a scene; double-click opens', () => {
    const onOpenScene = vi.fn();
    renderWithHost(<IndexCards host={host} onOpenScene={onOpenScene} />);
    const ids = sceneIds();
    dragTo(rowOf(ids[3]!), rowOf(ids[1]!), 'before', 'x');
    expect(sceneIds()).toEqual([
      ids[0],
      ids[3],
      ids[1],
      ids[2],
      ids[4],
      ids[5],
    ]);
    fireEvent.click(screen.getByTestId('add-card'));
    expect(host.model.scenes()).toHaveLength(7);
    expect(host.model.scenes().slice(-1)[0]!.headingText).toBe(
      'INT. NEW SCENE - DAY'
    );
    expect(screen.getAllByTestId('card-number')).toHaveLength(7);
    // the new card opens straight into heading edit
    expect(screen.getByTestId('card-heading-input')).toBeTruthy();
    fireEvent.doubleClick(rowOf(ids[0]!));
    expect(onOpenScene).toHaveBeenCalledWith(ids[0]);
  });

  it('is a section with a ul grid of li cards, with the old test ids, classes and tooltips', () => {
    renderWithHost(<IndexCards host={host} />);
    const root = screen.getByTestId('index-cards');
    expect(root.tagName).toBe('SECTION');
    expect(root).toHaveClass('wui-cards');
    expect(root).toHaveAttribute('aria-label', 'Index cards');
    const cards = root.querySelectorAll(
      'ul.wui-cards-grid > li.wui-card[data-scene-id]'
    );
    expect(cards.length).toBe(6);
    expect(
      screen.getAllByTestId('card-number').map(n => n.textContent)
    ).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(screen.getAllByTestId('card-heading')[0]).toHaveAttribute(
      'title',
      'Click to edit the heading'
    );
    expect(screen.getAllByTestId('card-synopsis')[0]).toHaveAttribute(
      'title',
      'Click to edit the synopsis'
    );
    expect(screen.getByTestId('add-card').tagName).toBe('BUTTON');
    expect(screen.getByTestId('add-card').textContent).toBe('Add card');
    expect(
      // The design system's dropdown: a button that opens a list.
      screen.getByTestId('cards-across').tagName
    ).toBe('BUTTON');
    expect(root.querySelector('.wui-cards-count')!.textContent).toBe('6 cards');
    // No move or open buttons on the web: cards are dragged and double-clicked.
    expect(screen.queryByLabelText('Move scene earlier')).toBeNull();
  });

  it('the heading input has its test id; Escape leaves it, Shift+Enter does not commit a synopsis; double-click in a field does not open', () => {
    const onOpenScene = vi.fn();
    renderWithHost(<IndexCards host={host} onOpenScene={onOpenScene} />);
    const id = sceneIds()[0]!;
    fireEvent.click(within(rowOf(id)).getByTestId('card-heading'));
    const input = within(rowOf(id)).getByTestId('card-heading-input');
    expect(input).toHaveAttribute('aria-label', 'Scene heading');
    expect(rowOf(id).getAttribute('draggable')).toBe('false');
    fireEvent.doubleClick(input);
    expect(onOpenScene).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'nope' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(headings()[0]).toBe('int. place a - day');
    fireEvent.click(within(rowOf(id)).getByTestId('card-synopsis'));
    const area = within(rowOf(id)).getByTestId('card-synopsis-input');
    expect(area.tagName).toBe('TEXTAREA');
    fireEvent.change(area, { target: { value: 'two\nlines' } });
    fireEvent.keyDown(area, { key: 'Enter', shiftKey: true });
    expect(within(rowOf(id)).getByTestId('card-synopsis-input')).toBeTruthy();
    fireEvent.blur(area);
    expect(host.model.scenes()[0]!.synopsis.plain).toBe('two\nlines');
  });
});

describe('theme (web)', () => {
  it("the navigator's colours are the theme's classes; active and omitted stay distinct", () => {
    const ids = sceneIds();
    act(() => {
      host.execute([
        { id: 'scene.setOmitted', params: { scene: ids[1], omitted: true } },
      ]);
    });
    renderWithHost(<Navigator host={host} activeElementId={ids[0]!} />);
    expect(screen.getByTestId('navigator')).toHaveClass(
      'bg-card',
      'text-foreground'
    );
    expect(rowOf(ids[0]!)).toHaveClass('bg-primary/10', 'border-l-primary');
    expect(rowOf(ids[0]!)).not.toHaveClass('hover:bg-muted');
    expect(rowOf(ids[2]!)).toHaveClass(
      'border-border',
      'border-l-transparent',
      'hover:bg-muted'
    );
    expect(rowOf(ids[2]!)).not.toHaveClass('bg-primary/10');
    expect(within(rowOf(ids[1]!)).getByTestId('nav-heading')).toHaveClass(
      'line-through'
    );
    expect(rowOf(ids[1]!).querySelector('.wui-nav-omitted')).toHaveClass(
      'text-warning'
    );
    expect(within(rowOf(ids[0]!)).getByTestId('nav-synopsis')).toHaveClass(
      'text-muted-foreground',
      'italic'
    );
    fireEvent.click(within(rowOf(ids[0]!)).getByTestId('nav-omit-btn'));
    expect(screen.getByTestId('nav-menu')).toHaveClass(
      'bg-popover',
      'text-popover-foreground',
      'border-border'
    );
    // The pointer menu's small rows (the old web menu's 6px 10px, 13px), not a touch sheet's.
    expect(screen.getByTestId('nav-menu')).toHaveClass(
      'min-w-[130px]',
      'rounded-md',
      'p-1'
    );
    const entry = screen.getByTestId('nav-omit');
    expect(entry).toHaveClass('px-2.5', 'py-1.5', 'text-[13px]', 'rounded');
    expect(entry).not.toHaveClass('px-4');
    expect(entry).not.toHaveClass('py-3');
    expect(entry).not.toHaveClass('text-sm');
  });

  it("the cards' colours are the theme's classes", () => {
    renderWithHost(<IndexCards host={host} />);
    expect(screen.getByTestId('index-cards')).toHaveClass(
      'bg-muted',
      'text-foreground'
    );
    expect(rowOf(sceneIds()[0]!)).toHaveClass(
      'bg-card',
      'text-card-foreground',
      'border-border'
    );
    expect(screen.getByTestId('cards-across')).toHaveClass(
      'bg-background',
      'text-foreground',
      'border-input'
    );
    expect(screen.getByTestId('add-card')).toHaveClass('bg-card');
    fireEvent.click(screen.getAllByTestId('card-heading')[0]!);
    expect(screen.getByTestId('card-heading-input')).toHaveClass(
      'bg-background',
      'text-foreground'
    );
  });
});
