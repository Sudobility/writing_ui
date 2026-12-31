import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { UI_PLATFORM } from '@sudobility/ui';
import {
  ActionMenu,
  Box,
  Input,
  Pressable,
  ReorderItem,
  ReorderList,
  ScrollArea,
  Text,
  cn,
  useKeyboardShortcut,
  type ReorderDrop,
} from '@sudobility/ui/components';
import type { ScriptEditorHost } from '../editing/editor-host';
import { useEditorSelection } from '../editing/selection-store';
import { useTexts } from '../host';
import { PressText, fieldKeys, pressOnly } from '../parts';
import {
  dropScene,
  moveSceneBy,
  sceneLabel,
  setSceneOmitted,
  setSynopsis,
} from './structure-ops';
import { useScenes } from './useScenes';

/**
 * The scrollable scene list: number, heading, synopsis. Press a row to jump,
 * a synopsis to edit it.
 *
 * - Web: a `nav` of `li[data-scene-id]` rows (`wui-nav-*` classes). Drag a
 *   row to reorder; right-click it, or press its `⋯` button (`nav-omit-btn`,
 *   shown on hover), for the omit / restore menu (the contract's
 *   `ActionMenu` at the pointer: `nav-menu`, `nav-omit`; closed by Escape
 *   or by a press anywhere else, which still reaches what it landed on);
 *   the active row is scrolled into view.
 * - React Native: rows with move up / down buttons and an omit / restore
 *   button that acts at once (no drag, no menu).
 */
export interface NavigatorProps {
  host: ScriptEditorHost;
  /** Called with the scene heading's element id when a row is pressed. */
  onJumpTo?(elementId: string): void;
  /** The element the caret is in; its scene is highlighted. Defaults to the mounted editor's selection. */
  activeElementId?: string | null;
  /** Classes of the outer box (it fills its parent by default). */
  className?: string;
}

const WEB = UI_PLATFORM === 'web';

// Static class strings: Tailwind reads them from the source. The `wui-*`
// names are the web's hooks (e2e selectors, drag marks in editor.css).
const ROW = WEB
  ? 'wui-nav-row relative cursor-pointer border-b border-l-4 border-border py-2 pl-2.5 pr-3'
  : 'border-b border-l-[3px] border-border px-2.5 py-2';
const ROW_ACTIVE = WEB
  ? 'wui-active border-l-primary bg-primary/10'
  : 'border-l-transparent bg-primary/10';
const ROW_IDLE = WEB
  ? 'border-l-transparent hover:bg-muted'
  : 'border-l-transparent';
const HEAD = WEB
  ? 'wui-nav-head flex flex-row items-baseline gap-2'
  : 'flex-row items-center gap-1.5';
const NUM = WEB
  ? 'wui-nav-num min-w-[1.6em] flex-none tabular-nums text-muted-foreground'
  : 'min-w-[22px] text-[11px] text-muted-foreground';
const HEADING = WEB
  ? 'wui-nav-heading min-w-0 flex-1 truncate font-semibold uppercase'
  : 'flex-1 text-[13px] font-semibold text-foreground';
const OMITTED_TAG = WEB
  ? 'wui-nav-omitted flex-none rounded-sm border border-warning/50 px-1 text-[10px] tracking-wide text-warning'
  : 'text-[10px] font-bold text-destructive';
const SYNOPSIS = WEB
  ? 'wui-nav-synopsis ml-[calc(1.6em+8px)] mt-0.5 block cursor-text truncate'
  : 'mt-0.5 text-xs';
const SYNOPSIS_INPUT = WEB
  ? 'wui-nav-synopsis-input ml-[calc(1.6em+8px)] mt-0.5 block w-[calc(100%-1.6em-8px)] rounded border border-input bg-background px-1 text-foreground'
  : 'mt-0.5 rounded border border-input px-1.5 py-1 text-xs text-foreground';
const ROW_BUTTON = WEB
  ? 'wui-nav-omit-btn ml-auto flex-none cursor-pointer px-1 leading-none text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover:opacity-100'
  : 'px-1.5 py-0.5';
const GLYPH = 'text-sm text-muted-foreground';
/** The web's omit / restore menu: a 130px-wide panel with a 4px inset, rows of 6px 10px in 13px text. */
const MENU =
  'wui-nav-menu min-w-[130px] rounded-md bg-popover p-1 text-popover-foreground';
const MENU_ITEM = 'rounded px-2.5 text-[13px]';
/** The web's marks of a drag (editor.css): the row picked up, and the edge a drop would land on. */
const DRAG_MARKS = WEB
  ? {
      draggingClassName: 'wui-dragging',
      beforeClassName: 'wui-drop-before',
      afterClassName: 'wui-drop-after',
    }
  : undefined;
/** React Native cuts a line of text short; the web truncates with classes. */
const ONE_LINE = WEB ? undefined : 1;

interface RowProps {
  id: string;
  label: string;
  heading: string;
  synopsis: string;
  omitted: boolean;
  color: string | null;
  active: boolean;
  canUp: boolean;
  canDown: boolean;
  onJump(id: string): void;
  onSynopsis(id: string, value: string): void;
  onToggleOmit(id: string, omitted: boolean): void;
  onMove(id: string, delta: -1 | 1): void;
  onMenu(id: string, omitted: boolean, at: { x: number; y: number }): void;
}

const Row = memo(function Row(p: RowProps) {
  const texts = useTexts();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const start = () => {
    setDraft(p.synopsis);
    setEditing(true);
  };
  const commit = () => {
    setEditing(false);
    if (draft !== p.synopsis) p.onSynopsis(p.id, draft);
  };
  const omitLabel = p.omitted
    ? texts.navigator.restoreScene
    : texts.navigator.omitScene;
  return (
    <ReorderItem
      id={p.id}
      // The web's rows are selected as `li[data-scene-id]`.
      testID={WEB ? undefined : 'nav-row'}
      className={cn(
        ROW,
        WEB && 'group',
        p.active ? ROW_ACTIVE : ROW_IDLE,
        // Web: the heading is struck through. React Native: the whole row is dimmed.
        p.omitted && (WEB ? 'wui-omitted' : 'opacity-[0.55]')
      )}
      {...DRAG_MARKS}
      // Not dragged while its synopsis is being edited.
      draggable={!editing}
      // `data-active` is the scene the caret is in (present only then), never the drag's mark.
      data={{ 'scene-id': p.id, active: p.active || undefined }}
      reveal={p.active}
      // The scene's own colour (data) on the left edge.
      dynamicStyle={p.color ? { borderLeftColor: p.color } : undefined}
      onClick={() => p.onJump(p.id)}
      // The web's right-click opens the menu at the pointer; React Native has its own buttons.
      onContextMenu={WEB ? at => p.onMenu(p.id, p.omitted, at) : undefined}
    >
      <Box className={HEAD}>
        <Text bare as='span' className={NUM} testID='nav-number'>
          {p.label}
        </Text>
        <Text
          bare
          as='span'
          className={cn(HEADING, WEB && p.omitted && 'line-through opacity-60')}
          testID='nav-heading'
          numberOfLines={ONE_LINE}
        >
          {p.heading || texts.scenes.untitled}
        </Text>
        {p.omitted ? (
          <Text bare as='span' className={OMITTED_TAG}>
            {texts.scenes.omitted}
          </Text>
        ) : null}
        {WEB ? (
          // The web opens the omit / restore menu at the button.
          <Pressable
            className={ROW_BUTTON}
            testID='nav-omit-btn'
            title={omitLabel}
            onClick={pressOnly(at => p.onMenu(p.id, p.omitted, at))}
          >
            ⋯
          </Pressable>
        ) : (
          // React Native has no drag and no menu: move buttons, and one press omits or restores.
          <>
            <Pressable
              className={ROW_BUTTON}
              testID='nav-move-up'
              aria-label={texts.navigator.moveUp}
              disabled={!p.canUp}
              // The glyph dims itself.
              dimDisabled={false}
              onClick={pressOnly(() => p.onMove(p.id, -1))}
            >
              <Text bare className={cn(GLYPH, !p.canUp && 'opacity-30')}>
                ↑
              </Text>
            </Pressable>
            <Pressable
              className={ROW_BUTTON}
              testID='nav-move-down'
              aria-label={texts.navigator.moveDown}
              disabled={!p.canDown}
              dimDisabled={false}
              onClick={pressOnly(() => p.onMove(p.id, 1))}
            >
              <Text bare className={cn(GLYPH, !p.canDown && 'opacity-30')}>
                ↓
              </Text>
            </Pressable>
            <Pressable
              className={ROW_BUTTON}
              testID='nav-omit-btn'
              aria-label={omitLabel}
              onClick={pressOnly(() => p.onToggleOmit(p.id, p.omitted))}
            >
              <Text bare className={GLYPH}>
                {p.omitted ? '⟲' : '⋯'}
              </Text>
            </Pressable>
          </>
        )}
      </Box>
      {editing ? (
        // The bare field: its classes are its whole look, and a click in it does not jump.
        <Input
          unstyled
          stopPressPropagation
          className={SYNOPSIS_INPUT}
          testID='nav-synopsis-input'
          aria-label={texts.scenes.synopsisLabel}
          autoFocus
          spellCheck
          autoCorrect={WEB ? 'off' : undefined}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={fieldKeys(commit, () => setEditing(false))}
        />
      ) : (
        <PressText
          className={cn(
            SYNOPSIS,
            p.synopsis
              ? WEB
                ? 'text-foreground/70'
                : 'text-muted-foreground'
              : cn(WEB && 'wui-empty', 'italic text-muted-foreground')
          )}
          testID='nav-synopsis'
          title={texts.scenes.editSynopsisHint}
          // A press edits the synopsis and does not jump.
          onPress={start}
        >
          {p.synopsis || texts.scenes.addSynopsis}
        </PressText>
      )}
    </ReorderItem>
  );
});

export function Navigator({
  host,
  onJumpTo,
  activeElementId,
  className,
}: NavigatorProps) {
  const texts = useTexts();
  const scenes = useScenes(host);
  const selection = useEditorSelection(host);
  const activeEl =
    activeElementId !== undefined
      ? activeElementId
      : (selection?.head.elementId ?? null);
  // `scenes` changes only when a row's shown data changes, so this runs once per real change; the lookup itself is one map hit.
  const activeId = useMemo(
    () =>
      activeEl ? (host.model.sceneOf(activeEl as never)?.id ?? null) : null,
    [host, activeEl, scenes]
  );

  const hostRef = useRef(host);
  hostRef.current = host;
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const jumpRef = useRef(onJumpTo);
  jumpRef.current = onJumpTo;
  const [menu, setMenu] = useState<{
    id: string;
    omitted: boolean;
    at: { x: number; y: number };
  } | null>(null);

  const onJump = useCallback((id: string) => jumpRef.current?.(id), []);
  const onSynopsis = useCallback(
    (id: string, v: string) => void setSynopsis(hostRef.current, id, v),
    []
  );
  const onToggleOmit = useCallback(
    (id: string, omitted: boolean) =>
      void setSceneOmitted(hostRef.current, id, !omitted),
    []
  );
  const onMove = useCallback(
    (id: string, delta: -1 | 1) =>
      void moveSceneBy(hostRef.current, scenesRef.current, id, delta),
    []
  );
  const onDrop = useCallback(
    (moving: string, over: string, drop: ReorderDrop) =>
      void dropScene(
        hostRef.current,
        scenesRef.current,
        moving,
        over,
        drop.side
      ),
    []
  );
  const onMenu = useCallback(
    (id: string, omitted: boolean, at: { x: number; y: number }) =>
      setMenu({ id, omitted, at }),
    []
  );
  const closeMenu = useCallback(() => setMenu(null), []);
  // The web's menu closes on Escape wherever the focus is (the menu itself answers it only while it has the focus).
  useKeyboardShortcut('Escape', closeMenu, {
    enabled: WEB && menu !== null,
    allowInInputs: true,
    preventDefault: false,
  });

  const body = (
    <>
      {scenes.length === 0 ? (
        <Text
          bare
          as='p'
          className={cn(
            WEB ? 'wui-nav-empty' : 'text-sm',
            'p-4 text-muted-foreground'
          )}
        >
          {texts.navigator.empty}
        </Text>
      ) : (
        <ReorderList
          as='ul'
          axis='y'
          // React Native: the rows bring their own move buttons.
          hideMoveButtons
          onReorder={onDrop}
          className={WEB ? 'wui-nav-list' : undefined}
        >
          {scenes.map((s, i) => (
            <Row
              key={s.id}
              id={s.id}
              label={sceneLabel(s)}
              heading={s.headingText}
              synopsis={s.synopsis.plain}
              omitted={s.omitted}
              color={s.color}
              active={s.id === activeId}
              canUp={i > 0}
              canDown={i + 1 < scenes.length}
              onJump={onJump}
              onSynopsis={onSynopsis}
              onToggleOmit={onToggleOmit}
              onMove={onMove}
              onMenu={onMenu}
            />
          ))}
        </ReorderList>
      )}
      {/* The omit / restore menu at the point of the right-click or of the row's button (web only: nothing opens it on React Native). */}
      <ActionMenu
        open={menu !== null}
        onClose={closeMenu}
        anchor={menu?.at}
        testID='nav-menu'
        // A pointer's menu, as the web's always was: small rows, and a press
        // anywhere else closes it and still reaches what it landed on (a
        // right-click on another row moves the menu there).
        density='compact'
        passThrough
        className={WEB ? MENU : undefined}
        itemClassName={WEB ? MENU_ITEM : undefined}
        items={
          menu
            ? [
                {
                  label: menu.omitted
                    ? texts.navigator.restoreScene
                    : texts.navigator.omitScene,
                  testID: 'nav-omit',
                  onClick: () =>
                    void setSceneOmitted(
                      hostRef.current,
                      menu.id,
                      !menu.omitted
                    ),
                },
              ]
            : []
        }
      />
    </>
  );

  // The box that scrolls. Web: the `nav` itself (scrolling is a class there). React Native: a scroll view.
  const label = texts.navigator.label;
  return WEB ? (
    <Box
      as='nav'
      className={cn(
        'wui-navigator box-border h-full overflow-y-auto bg-card text-[13px] leading-snug text-foreground',
        className
      )}
      aria-label={label}
      testID='navigator'
    >
      {body}
    </Box>
  ) : (
    <ScrollArea
      className={cn('flex-1', className)}
      aria-label={label}
      testID='navigator'
    >
      {body}
    </ScrollArea>
  );
}
