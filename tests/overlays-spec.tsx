// The shared editor overlays (`src/editing/EditorOverlays.tsx`) over plain
// geometry: no editor, no DOM measurement, no native layout. Run once as the
// web (`overlays.test.tsx`) and once as React Native
// (`overlays-native.test.tsx`, `UI_PLATFORM` mocked off the web).
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSelectionStore } from '../src';
import {
  CommentMarkers,
  CueList,
  RemoteCarets,
  ThumbnailMarkers,
  TypeBubble,
} from '../src/editing/EditorOverlays';
import type {
  CueCompletion,
  Rect,
  SurfaceMeasure,
} from '../src/platform/EditorSurface.types';
import { createMemoryHost, type MemoryHost } from './memory-host';
import { renderWithHost } from './render';

const SEED = [
  { style: 'st_scene_heading', text: 'int. lab - day' },
  { style: 'st_action', text: 'Dust floats in the light.' },
  { style: 'st_character', text: 'adam' },
  { style: 'st_dialogue', text: 'Hold the door.' },
  { style: 'st_character', text: 'ANKER (V.O.)' },
  { style: 'st_dialogue', text: 'Please.' },
  { style: 'st_character', text: 'a' },
  { style: 'st_action', text: '' },
];

export function overlaySpecs(platform: 'web' | 'native') {
  const WEB = platform === 'web';
  let host: MemoryHost;
  let ids: string[];
  const completeCue = vi.fn();

  /** Element `i` is a 600 × 20 box at y = 100 i; a caret is 7 px per character into it. */
  function measure(over: Partial<SurfaceMeasure> = {}): SurfaceMeasure {
    const block = (id: string): Rect | null => {
      const i = ids.indexOf(id);
      return i < 0 ? null : { x: 40, y: 100 * i, width: 600, height: 20 };
    };
    return {
      stamp: '0',
      focused: true,
      blockRect: block,
      caretRect: pos => {
        const b = block(pos.elementId);
        return b && { ...b, x: b.x + 7 * pos.offset, width: 0 };
      },
      completion: { current: null as CueCompletion | null },
      completeCue,
      ...over,
    };
  }
  const caretAt = (i: number, offset: number) =>
    act(() =>
      getSelectionStore(host).set({
        anchor: { elementId: ids[i]!, offset },
        head: { elementId: ids[i]!, offset },
      })
    );
  const px = (el: Element | null, side: 'left' | 'top' | 'height') =>
    (el as HTMLElement).style[side];

  beforeEach(() => {
    host = createMemoryHost({ seed: SEED });
    ids = host.model.elements().map(e => String(e.id));
    completeCue.mockClear();
  });
  afterEach(() => host.dispose());

  describe(`editor overlays from plain geometry (${platform})`, () => {
    it('remote carets: one per collaborator at the measured caret, named, in their own colour', () => {
      const cursors = new Map(
        [
          {
            clientId: 7,
            user: { id: 'u', name: 'Sam', color: 'rgb(225, 29, 72)' },
            cursor: { head: { elementId: ids[3]!, offset: 4 } },
          },
          { clientId: 9, cursor: { head: { elementId: ids[1]!, offset: 0 } } },
          { clientId: 11, cursor: { head: { elementId: 'gone', offset: 0 } } },
          { clientId: 12, cursor: null },
        ].map(c => [c.clientId, c] as never)
      );
      const r = renderWithHost(
        <RemoteCarets
          measure={measure()}
          model={host.model}
          cursors={cursors as never}
        />
      );
      const carets = WEB
        ? [...r.container.querySelectorAll('.wui-remote-caret')]
        : screen.getAllByTestId('remote-caret');
      expect(carets).toHaveLength(2); // a caret in a missing element, and no cursor, draw nothing
      expect(carets.map(c => c.textContent)).toEqual(['Sam', 'Guest']);
      expect(px(carets[0]!, 'left')).toBe('68px');
      expect(px(carets[0]!, 'top')).toBe('300px');
      expect(px(carets[0]!, 'height')).toBe('20px');
      expect(px(carets[1]!, 'left')).toBe('40px');
      expect(px(carets[1]!, 'top')).toBe('100px');
      const sam = carets[0] as HTMLElement;
      if (WEB) {
        expect(sam).toHaveAttribute('data-remote-cursor', '7');
        expect(sam.style.backgroundColor).toBe('rgb(225, 29, 72)');
        expect(sam.parentElement).toHaveClass('wui-overlay');
        expect(sam.parentElement).toHaveAttribute('aria-hidden', 'true');
      } else {
        expect(r.container.innerHTML).not.toContain('wui-');
        expect(sam.style.borderColor).toBe('rgb(225, 29, 72)');
        // One without a colour takes the theme's.
        expect(carets[1]).toHaveClass('border-primary');
      }
    });

    it('comment markers: a badge with the count at the top of each commented element; a press opens it', () => {
      const onOpen = vi.fn();
      const counts = new Map([
        [ids[1]!, 2],
        [ids[4]!, 1],
        ['gone', 3],
      ]);
      const r = renderWithHost(
        <CommentMarkers measure={measure()} counts={counts} onOpen={onOpen} />
      );
      const markers = WEB
        ? [...r.container.querySelectorAll('.wui-comment-marker')]
        : screen.getAllByTestId('comment-marker');
      expect(markers.map(m => m.textContent)).toEqual(['2', '1']);
      expect(markers.map(m => px(m, 'top'))).toEqual(['100px', '400px']);
      expect(markers[0]).toHaveAttribute('title', '2 comments');
      fireEvent.click(markers[1]!);
      expect(onOpen).toHaveBeenCalledWith(ids[4]);
      if (WEB) {
        expect(markers[0]!.tagName).toBe('BUTTON');
        expect(markers[0]).toHaveAttribute('data-el-id', ids[1]);
        expect(screen.getByTestId('comments-gutter')).toHaveClass(
          'wui-overlay'
        );
      } else {
        expect(r.container.innerHTML).not.toContain('wui-');
        expect(markers[0]).toHaveAttribute('aria-label', '2 comments');
        expect(markers[0]).toHaveClass('bg-card', 'border-warning/60');
      }
    });

    it('comment and thumbnail markers draw nothing until their element is laid out', () => {
      const none = measure({ blockRect: () => null });
      const r = renderWithHost(
        <>
          <CommentMarkers measure={none} counts={new Map([[ids[1]!, 2]])} />
          <ThumbnailMarkers
            measure={none}
            thumbnails={new Map([[ids[0]!, { src: 'a.png' }]])}
          />
        </>
      );
      expect(r.container.innerHTML).toBe('');
      // Laid out later (the stamp changes): they appear.
      r.rerender(
        <CommentMarkers
          measure={measure({ stamp: '1' })}
          counts={new Map([[ids[1]!, 2]])}
        />
      );
      expect(r.container.textContent).toBe('2');
    });

    it('thumbnail markers: the image at the top of its element; a press opens it', () => {
      const onOpen = vi.fn();
      const r = renderWithHost(
        <ThumbnailMarkers
          measure={measure()}
          thumbnails={
            new Map([
              [ids[0]!, { src: 'https://example.test/a.png', alt: 'Board' }],
              [ids[4]!, { src: 'https://example.test/b.png' }],
            ])
          }
          onOpen={onOpen}
        />
      );
      const markers = screen.getAllByLabelText('View storyboard');
      expect(markers.map(m => px(m, 'top'))).toEqual(['0px', '400px']);
      const images = [...r.container.querySelectorAll('img')];
      expect(images.map(i => i.getAttribute('src'))).toEqual([
        'https://example.test/a.png',
        'https://example.test/b.png',
      ]);
      expect(images.map(i => i.getAttribute('alt'))).toEqual(['Board', '']);
      fireEvent.click(markers[0]!);
      expect(onOpen).toHaveBeenCalledWith(ids[0]);
      if (WEB) {
        expect(markers[0]).toHaveClass('wui-storyboard-marker');
        expect(markers[0]).toHaveAttribute('data-el-id', ids[0]);
        expect(screen.getByTestId('scene-thumbnail-gutter')).toHaveClass(
          'wui-overlay'
        );
      } else {
        expect(r.container.innerHTML).not.toContain('wui-');
        expect(markers[0]).toHaveAttribute('data-testid', 'storyboard-marker');
        expect(markers[0]).toHaveClass('bg-card', 'border-border');
      }
    });

    it('the cue list: the matching names under the start of the cue; a press takes one; the keys reach it', () => {
      const m = measure();
      const onOpenChange = vi.fn();
      const r = renderWithHost(
        <CueList
          measure={m}
          host={host}
          model={host.model}
          readOnly={false}
          onOpenChange={onOpenChange}
        />
      );
      expect(screen.queryByTestId('cue-complete')).toBeNull();
      expect(m.completion.current).toBeNull();
      caretAt(6, 1); // after the "a" of the last cue
      const list = screen.getByTestId('cue-complete');
      expect(onOpenChange).toHaveBeenLastCalledWith(true);
      expect(list).toHaveAttribute('aria-label', 'Characters');
      // Under the start of the line (offset 0), one line down.
      expect(px(list, 'left')).toBe('40px');
      expect(px(list, 'top')).toBe('620px');
      const options = screen.getAllByTestId('cue-option');
      expect(options.map(o => o.textContent)).toEqual(['ADAM', 'ANKER']);
      expect(options.map(o => o.getAttribute('aria-selected'))).toEqual([
        'true',
        'false',
      ]);
      // What the input glue drives: the highlighted name, the arrows, Escape.
      expect(m.completion.current!.current()).toBe('ADAM');
      act(() => m.completion.current!.move(1));
      expect(m.completion.current!.current()).toBe('ANKER');
      expect(
        screen.getAllByTestId('cue-option')[1]!.getAttribute('aria-selected')
      ).toBe('true');
      // The pointer moves the highlighted name too.
      fireEvent.mouseEnter(screen.getAllByTestId('cue-option')[0]!);
      expect(m.completion.current!.current()).toBe('ADAM');
      expect(
        screen
          .getAllByTestId('cue-option')
          .map(o => o.getAttribute('aria-selected'))
      ).toEqual(['true', 'false']);
      // Leaving a name keeps it; the next one entered takes over.
      fireEvent.mouseLeave(screen.getAllByTestId('cue-option')[0]!);
      expect(m.completion.current!.current()).toBe('ADAM');
      fireEvent.mouseEnter(screen.getAllByTestId('cue-option')[1]!);
      expect(m.completion.current!.current()).toBe('ANKER');
      // A press takes a name and does not take the keyboard from the editor.
      const down = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      act(() => void options[0]!.dispatchEvent(down));
      expect(down.defaultPrevented).toBe(true);
      fireEvent.click(options[0]!);
      expect(completeCue).toHaveBeenCalledWith('ADAM');
      if (WEB) {
        expect(list).toHaveClass('wui-cue-complete');
        expect(list).toHaveAttribute('role', 'listbox');
        expect(options[0]).toHaveClass('wui-cue-option');
        expect(list.parentElement).toHaveClass('wui-overlay');
      } else {
        expect(r.container.innerHTML).not.toContain('wui-');
        expect(list).toHaveClass('bg-popover', 'border-border');
        expect(screen.getAllByTestId('cue-option')[1]).toHaveClass(
          'bg-primary'
        );
      }
      act(() => m.completion.current!.close());
      expect(screen.queryByTestId('cue-complete')).toBeNull();
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
      expect(m.completion.current).toBeNull();
    });

    it('the cue list stays closed without the keyboard, when read-only, off a cue and before the end of what was typed', () => {
      const r = renderWithHost(
        <CueList
          measure={measure({ focused: false })}
          host={host}
          model={host.model}
          readOnly={false}
        />
      );
      caretAt(6, 1);
      expect(screen.queryByTestId('cue-complete')).toBeNull();
      r.rerender(
        <CueList measure={measure()} host={host} model={host.model} readOnly />
      );
      expect(screen.queryByTestId('cue-complete')).toBeNull();
      r.rerender(
        <CueList
          measure={measure()}
          host={host}
          model={host.model}
          readOnly={false}
        />
      );
      expect(screen.queryByTestId('cue-complete')).not.toBeNull();
      caretAt(6, 0);
      expect(screen.queryByTestId('cue-complete')).toBeNull();
      caretAt(1, 4);
      expect(screen.queryByTestId('cue-complete')).toBeNull();
    });

    it('the type hint: the type of an empty line under the caret, and of any line just after its type changed', () => {
      vi.useFakeTimers();
      try {
        const props = { host, model: host.model, readOnly: false };
        const r = renderWithHost(
          <TypeBubble measure={measure()} {...props} flash={null} />
        );
        expect(screen.queryByTestId('type-hint')).toBeNull();
        caretAt(1, 3); // a line with text: no hint
        expect(screen.queryByTestId('type-hint')).toBeNull();
        caretAt(7, 0); // the empty Action line
        const hint = screen.getByTestId('type-hint');
        expect(hint.textContent).toBe('ActionTab to change');
        expect(px(hint, 'left')).toBe('40px');
        expect(px(hint, 'top')).toBe('720px');
        if (WEB) {
          expect(hint).toHaveClass('wui-type-hint');
          expect(hint).toHaveAttribute('data-type', 'Action');
          expect(hint.parentElement).toHaveAttribute('aria-hidden', 'true');
        } else {
          expect(r.container.innerHTML).not.toContain('wui-');
          expect(hint).toHaveClass('bg-foreground');
        }
        // Not without the keyboard, not when read-only.
        r.rerender(
          <TypeBubble
            measure={measure({ focused: false })}
            {...props}
            flash={null}
          />
        );
        expect(screen.queryByTestId('type-hint')).toBeNull();
        r.rerender(
          <TypeBubble measure={measure()} {...props} readOnly flash={null} />
        );
        expect(screen.queryByTestId('type-hint')).toBeNull();
        // A line with text shows its type for a moment after the type was changed.
        caretAt(3, 5);
        r.rerender(
          <TypeBubble
            measure={measure()}
            {...props}
            flash={{ elementId: ids[3]!, n: 1 }}
          />
        );
        const flashed = screen.getByTestId('type-hint');
        expect(flashed.textContent).toContain('Dialogue');
        expect(px(flashed, 'left')).toBe('75px');
        act(() => void vi.advanceTimersByTime(1700));
        expect(screen.queryByTestId('type-hint')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });
}
