/**
 * The web's element style picker: the design system's dropdown (`Select`).
 * It replaced a native `<select>` whose type-ahead (a letter typed while the
 * closed select had the focus) silently restyled the current element; the
 * dropdown hands the keyboard back to the editor after a choice instead.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ElementStylePicker, ScriptEditor, getSelectionStore } from '../src';
import { createMemoryHost, type MemoryHost } from './memory-host';
import { renderWithHost } from './render';
import { chooseOption, openSelect } from './select-helper';

let host: MemoryHost;

function mount(select = true) {
  host = createMemoryHost();
  const r = renderWithHost(
    <>
      <ElementStylePicker host={host} />
      <ScriptEditor host={host} />
    </>
  );
  const trigger = r.container.querySelector(
    '[data-testid="style-picker"]'
  ) as HTMLButtonElement;
  const page = r.container.querySelector('.wui-page') as HTMLElement;
  // A selection is required for the picker to be enabled at all (ids.length > 0).
  const id = String(host.model.elements()[0]!.id);
  if (select)
    act(() => {
      getSelectionStore(host).set({
        anchor: { elementId: id, offset: 0 },
        head: { elementId: id, offset: 0 },
      });
    });
  return { trigger, page };
}

beforeEach(() => {
  document.getSelection()?.removeAllRanges();
});
afterEach(() => {
  vi.useRealTimers();
  host?.dispose();
});

describe('ElementStylePicker on the web', () => {
  it('is disabled and says so without a selection; shows the style of the selected element', () => {
    const { trigger } = mount(false);
    expect(trigger.disabled).toBe(true);
    expect(trigger.textContent).toBe('—');
    const id = String(host.model.elements()[0]!.id);
    act(() => {
      getSelectionStore(host).set({
        anchor: { elementId: id, offset: 0 },
        head: { elementId: id, offset: 0 },
      });
    });
    expect(trigger.disabled).toBe(false);
    expect(trigger.textContent).toBe('Scene Heading (⌘1)');
  });

  it('says "mixed" for a selection over several styles', () => {
    const { trigger } = mount();
    const all = host.model.elements().map(e => String(e.id));
    act(() => {
      getSelectionStore(host).set({
        anchor: { elementId: all[0]!, offset: 0 },
        head: { elementId: all[1]!, offset: 0 },
      });
    });
    expect(trigger.textContent).toBe('Mixed');
  });

  it("lists the template's styles with their shortcuts", () => {
    const { trigger } = mount();
    const options = openSelect(trigger).map(o => o.textContent);
    expect(options.slice(0, 3)).toEqual([
      'Scene Heading (⌘1)',
      'Action (⌘2)',
      'Character (⌘3)',
    ]);
    expect(options).toContain('Lyrics');
  });

  it('a choice applies the style and the keyboard goes back to the editor as the dropdown closes', () => {
    const { trigger, page } = mount();
    chooseOption(trigger, /^Dialogue/);
    expect(String(host.model.elements()[0]!.style)).toBe('st_dialogue');
    expect(screen.queryByRole('listbox')).toBeNull();
    // No timer: the dropdown hands the focus over itself (`onCloseAutoFocus`).
    expect(document.activeElement).toBe(page);
  });

  it('closed without a choice (Escape), the trigger keeps the keyboard', () => {
    const { trigger, page } = mount();
    openSelect(trigger);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).not.toBe(page);
    expect(String(host.model.elements()[0]!.style)).toBe('st_scene_heading');
  });

  it('a letter typed on the closed, focused trigger is not a choice', () => {
    const { trigger } = mount();
    act(() => trigger.focus());
    // The dropdown's type-ahead would take "d" for Dialogue.
    for (const key of ['d', 'D', 'a', '3']) fireEvent.keyDown(trigger, { key });
    expect(String(host.model.elements()[0]!.style)).toBe('st_scene_heading');
    expect(screen.queryByRole('listbox')).toBeNull();
    // Space still opens it.
    fireEvent.keyDown(trigger, { key: ' ' });
    expect(screen.getByRole('listbox')).toBeTruthy();
  });
});

describe('ElementStylePicker: a themed dropdown', () => {
  it("keeps its class hook and takes the theme's colours, so it reads in dark mode", () => {
    const { trigger } = mount();
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger).toHaveClass(
      'wui-style-picker',
      'bg-background',
      'text-foreground',
      'border-input'
    );
    expect(trigger).toHaveAttribute('aria-label', 'Element style');
  });
});
