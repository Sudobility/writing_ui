// `Navigator`, `IndexCards` and `ElementStylePicker` as React Native runs
// them: the shared components with `UI_PLATFORM` off the web. The contract's
// components (`Box`, `Text`, `Pressable`, `ScrollArea`, `ReorderList`,
// `Input`, `TextArea`) are the web's here (jsdom): what is checked is what
// the shared code hands them.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ElementStylePicker,
  IndexCards,
  Navigator,
  getSelectionStore,
} from '../src';
import {
  createMemoryHost,
  type MemoryHost,
  type SeedElement,
} from './memory-host';
import { renderWithHost } from './render';

vi.mock('@sudobility/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@sudobility/ui')>()),
  UI_PLATFORM: 'ios',
}));
const SEED: SeedElement[] = ['a', 'b', 'c'].flatMap((l, i) => [
  { style: 'st_scene_heading', text: `int. place ${l} - day` },
  { style: 'st_action', text: `Action in scene ${i + 1}.` },
]);

let host: MemoryHost;
const headings = () => host.model.scenes().map(s => s.headingText);
const sceneIds = () => host.model.scenes().map(s => String(s.id));

beforeEach(() => {
  host = createMemoryHost({ seed: SEED });
});
afterEach(() => {
  host.dispose();
});

describe('Navigator (React Native)', () => {
  it('a press anywhere on a row jumps; move buttons reorder; the ends are disabled', () => {
    const onJumpTo = vi.fn();
    renderWithHost(
      <Navigator host={host} onJumpTo={onJumpTo} className='mine' />
    );
    const list = screen.getByLabelText('Scene navigator');
    expect(list).toHaveAttribute('data-testid', 'navigator');
    expect(list).toHaveClass('flex-1', 'mine');
    expect(screen.getAllByTestId('nav-row')).toHaveLength(3);
    const ids = sceneIds();
    fireEvent.click(screen.getByText('int. place b - day'));
    expect(onJumpTo).toHaveBeenCalledWith(ids[1]);
    fireEvent.click(screen.getAllByTestId('nav-number')[2]!);
    expect(onJumpTo).toHaveBeenLastCalledWith(ids[2]);
    const ups = screen.getAllByLabelText('Move scene up');
    const downs = screen.getAllByLabelText('Move scene down');
    expect(ups[0]).toBeDisabled();
    expect(downs[2]).toBeDisabled();
    // The glyph dims itself: the button is not dimmed a second time.
    expect(ups[0]).not.toHaveClass('opacity-50');
    expect(ups[0]!.firstElementChild).toHaveClass('opacity-30');
    expect(ups[0]).toHaveAttribute('data-testid', 'nav-move-up');
    expect(downs[0]).toHaveAttribute('data-testid', 'nav-move-down');
    fireEvent.click(downs[0]!);
    expect(sceneIds()).toEqual([ids[1], ids[0], ids[2]]);
    fireEvent.click(screen.getAllByLabelText('Move scene up')[1]!);
    expect(sceneIds()).toEqual(ids);
    fireEvent.click(screen.getAllByLabelText('Move scene down')[1]!);
    expect(sceneIds()).toEqual([ids[0], ids[2], ids[1]]); // down from the middle goes to the end
    expect(onJumpTo).toHaveBeenCalledTimes(2); // the buttons do not jump
  });

  it('the row button omits and restores at once (no menu), and says so', () => {
    renderWithHost(<Navigator host={host} />);
    const button = screen.getAllByLabelText('Omit scene')[1]!;
    expect(button).toHaveAttribute('data-testid', 'nav-omit-btn');
    expect(button.textContent).toBe('⋯');
    fireEvent.click(button);
    expect(screen.queryByTestId('nav-menu')).toBeNull();
    expect(host.model.scenes()[1]!.omitted).toBe(true);
    expect(screen.getByText('OMITTED')).toBeTruthy();
    expect(screen.getAllByTestId('nav-row')[1]).toHaveClass('opacity-[0.55]');
    const restore = screen.getByLabelText('Restore scene');
    expect(restore.textContent).toBe('⟲');
    fireEvent.click(restore);
    expect(host.model.scenes()[1]!.omitted).toBe(false);
  });

  it('edits a synopsis in place: the submit key and blur commit', () => {
    const onJumpTo = vi.fn();
    renderWithHost(<Navigator host={host} onJumpTo={onJumpTo} />);
    // A text that takes a press, not a link (the old rows' plain pressable).
    expect(screen.getAllByTestId('nav-synopsis')[0]).not.toHaveAttribute(
      'role'
    );
    fireEvent.click(screen.getAllByTestId('nav-synopsis')[0]!);
    expect(onJumpTo).not.toHaveBeenCalled();
    const input = screen.getByLabelText('Synopsis');
    expect(input).toHaveAttribute('data-testid', 'nav-synopsis-input');
    fireEvent.change(input, { target: { value: 'She arrives' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(host.model.scenes()[0]!.synopsis.plain).toBe('She arrives');
    expect(screen.getByText('She arrives')).toBeTruthy();
    fireEvent.click(screen.getAllByTestId('nav-synopsis')[1]!);
    fireEvent.change(screen.getByLabelText('Synopsis'), {
      target: { value: 'He leaves' },
    });
    fireEvent.blur(screen.getByLabelText('Synopsis'));
    expect(host.model.scenes()[1]!.synopsis.plain).toBe('He leaves');
  });

  it("a row keeps its sizes; its colours are the theme's; a scene colour is its left border", () => {
    // The second scene has a colour of its own (no command sets one here: the model is asked through a stand-in).
    const scenes = host.model.scenes.bind(host.model);
    vi.spyOn(host.model, 'scenes').mockImplementation(() =>
      scenes().map((s, i) => (i === 1 ? { ...s, color: '#ff0000' } : s))
    );
    renderWithHost(<Navigator host={host} activeElementId={sceneIds()[0]!} />);
    const rows = screen.getAllByTestId('nav-row');
    expect(rows[0]).toHaveClass(
      'px-2.5',
      'py-2',
      'border-l-[3px]',
      'border-border',
      'bg-primary/10'
    );
    expect(rows[1]).not.toHaveClass('bg-primary/10');
    expect(screen.getByText('int. place a - day')).toHaveClass(
      'text-[13px]',
      'font-semibold',
      'text-foreground'
    );
    expect(rows[1]!.style.borderLeftColor).toBe('rgb(255, 0, 0)');
    expect(rows[0]!.getAttribute('style')).toBeNull();
    // Nothing of the web's hooks: no `wui-*` class, no `data-active`.
    expect(rows[0]!.className).not.toContain('wui-');
    expect(rows[0]).not.toHaveAttribute('data-active', 'false');
  });
});

describe('IndexCards (React Native)', () => {
  it('a stepper sets the cards across (1 to 9): the columns handed to the list', () => {
    renderWithHost(<IndexCards host={host} cardsAcross={2} className='mine' />);
    const root = screen.getByLabelText('Index cards');
    expect(root).toHaveClass('flex-1', 'mine');
    expect(screen.queryByTestId('cards-across')).toBeNull(); // no select
    // The web's list (here) turns `columns` into grid columns; React Native's into each card's share of the width.
    const columns = () =>
      screen.getAllByTestId('card')[0]!.parentElement!.style
        .gridTemplateColumns;
    expect(columns()).toBe('repeat(2, minmax(0, 1fr))');
    fireEvent.click(screen.getByTestId('cards-across-fewer'));
    expect(columns()).toBe('repeat(1, minmax(0, 1fr))');
    fireEvent.click(screen.getByLabelText('Fewer cards across'));
    expect(columns()).toBe('repeat(1, minmax(0, 1fr))');
    fireEvent.click(screen.getByLabelText('More cards across'));
    expect(screen.getByTestId('cards-across-more')).toBeTruthy();
    expect(columns()).toBe('repeat(2, minmax(0, 1fr))');
    expect(screen.getByText('3 cards')).toBeTruthy();
    // The cards scroll under a fixed bar.
    expect(
      screen.getAllByTestId('card')[0]!.closest('.flex-1')!.parentElement
    ).toBe(screen.getByTestId('index-cards'));
  });

  it('a press on the card body opens the scene; the fields and buttons do not', () => {
    const onOpenScene = vi.fn();
    renderWithHost(<IndexCards host={host} onOpenScene={onOpenScene} />);
    const ids = sceneIds();
    fireEvent.click(screen.getAllByTestId('card-number')[1]!);
    expect(onOpenScene).toHaveBeenCalledWith(ids[1]);
    fireEvent.click(screen.getAllByTestId('card-move-later')[0]!);
    expect(sceneIds()).toEqual([ids[1], ids[0], ids[2]]);
    fireEvent.click(screen.getAllByLabelText('Move scene earlier')[1]!);
    expect(sceneIds()).toEqual(ids);
    expect(screen.getAllByTestId('card-move-earlier')[0]).toBeDisabled();
    // Pressed to edit it, not a link; cut after two lines.
    const heading = screen.getAllByTestId('card-heading')[0]!;
    expect(heading).not.toHaveAttribute('role');
    expect(heading.style.webkitLineClamp).toBe('2');
    fireEvent.click(heading);
    expect(onOpenScene).toHaveBeenCalledTimes(1);
    const input = screen.getByLabelText('Scene heading');
    expect(input).toHaveAttribute('data-testid', 'card-heading-input');
    fireEvent.change(input, { target: { value: 'EXT. ROAD - NIGHT' } });
    fireEvent.blur(input);
    expect(headings()[0]).toBe('EXT. ROAD - NIGHT');
    fireEvent.click(screen.getAllByTestId('card-heading')[1]!);
    fireEvent.change(screen.getByLabelText('Scene heading'), {
      target: { value: 'INT. BARN - DAY' },
    });
    fireEvent.keyDown(screen.getByLabelText('Scene heading'), { key: 'Enter' });
    expect(headings()[1]).toBe('INT. BARN - DAY');
  });

  it('Add card appends a scene and edits its heading; the synopsis is a multiline field committed on blur', () => {
    renderWithHost(<IndexCards host={host} />);
    expect(screen.getByLabelText('Add card')).toHaveAttribute(
      'data-testid',
      'add-card'
    );
    fireEvent.click(screen.getByLabelText('Add card'));
    expect(headings().length).toBe(4);
    expect(screen.getByLabelText('Scene heading')).toHaveValue(
      'INT. NEW SCENE - DAY'
    );
    fireEvent.blur(screen.getByLabelText('Scene heading'));
    fireEvent.click(screen.getAllByText('Add synopsis')[0]!);
    const area = screen.getByLabelText('Synopsis');
    expect(area).toHaveAttribute('data-testid', 'card-synopsis-input');
    expect(area.tagName).toBe('TEXTAREA');
    fireEvent.change(area, { target: { value: 'Opening' } });
    fireEvent.keyDown(area, { key: 'Enter' }); // a new line, not a commit
    expect(host.model.scenes()[0]!.synopsis.plain).toBe('');
    fireEvent.blur(area);
    expect(host.model.scenes()[0]!.synopsis.plain).toBe('Opening');
  });

  it("a card's colours are the theme's", () => {
    renderWithHost(<IndexCards host={host} />);
    expect(screen.getAllByTestId('card')[0]).toHaveClass(
      'bg-card',
      'border-border',
      'border-t-[3px]'
    );
    expect(screen.getByTestId('add-card')).toHaveClass('bg-primary');
  });
});

describe('ElementStylePicker (React Native)', () => {
  it('is a bar of chips: the current style is marked, a press applies one', () => {
    renderWithHost(<ElementStylePicker host={host} className='mine' />);
    const bar = screen.getByTestId('style-picker');
    expect(bar).toHaveClass('mine');
    expect(bar).not.toHaveClass('wui-style-picker');
    const chip = (name: string) => screen.getByLabelText(`Set style ${name}`);
    expect(chip('Action')).toBeDisabled();
    expect(chip('Action')).toHaveAttribute(
      'data-testid',
      'style-picker-st_action'
    );
    // Only the styles: no "no selection" or "mixed" chip.
    expect(screen.queryByText('—')).toBeNull();
    const id = String(host.model.elements()[1]!.id);
    act(() =>
      getSelectionStore(host).set({
        anchor: { elementId: id, offset: 0 },
        head: { elementId: id, offset: 0 },
      })
    );
    expect(chip('Action')).not.toBeDisabled();
    expect(chip('Action')).toHaveClass('bg-primary', 'border-primary');
    expect(chip('Dialogue')).toHaveClass('bg-muted', 'border-border');
    // No keyboard shortcut in a chip's text.
    expect(within(chip('Action')).getByText('Action')).toBeTruthy();
    fireEvent.click(chip('Dialogue'));
    expect(String(host.model.elements()[1]!.style)).toBe('st_dialogue');
  });
});
