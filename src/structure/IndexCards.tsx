import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { UI_PLATFORM } from '@sudobility/ui';
import {
  Box,
  Input,
  Pressable,
  ReorderItem,
  ReorderList,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  TextArea,
  cn,
  type ReorderDrop,
} from '@sudobility/ui/components';
import type { ScriptEditorHost } from '../editing/editor-host';
import { defaultSpellingPolicy } from '../editing/spelling';
import { useTexts } from '../host';
import { PressText, fieldKeys, pressOnly } from '../parts';
import { plural } from '../texts';
import {
  appendScene,
  dropScene,
  moveSceneBy,
  sceneLabel,
  setHeadingText,
  setSynopsis,
} from './structure-ops';
import { useScenes } from './useScenes';

/**
 * A grid of scene cards: number, heading, synopsis, edited in place; "Add
 * card" appends a scene and starts editing its heading.
 *
 * - Web: a `section` (`index-cards`) with a `ul` grid of `li[data-scene-id]`
 *   cards (`wui-card*` classes). Drag a card to reorder, double-click it to
 *   open its scene; a "cards across" dropdown (the design system's
 *   `Select`, `cards-across`).
 * - React Native: cards with move earlier / later buttons; a press on a
 *   card's body opens its scene; "cards across" is a − / ＋ stepper.
 */
export interface IndexCardsProps {
  host: ScriptEditorHost;
  /** Cards per row, 1..9 (default 4). The toolbar's control changes it locally. */
  cardsAcross?: number;
  /** Web: a card was double-clicked. React Native: a card's body was pressed. The scene heading's element id. */
  onOpenScene?(elementId: string): void;
  /** Classes of the outer box (it fills its parent by default). */
  className?: string;
}

const WEB = UI_PLATFORM === 'web';
const ACROSS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const clampAcross = (n: number | undefined) =>
  Math.min(9, Math.max(1, Math.round(n ?? 4)));

// Static class strings: Tailwind reads them from the source. The `wui-*`
// names are the web's hooks (e2e selectors, drag marks in editor.css).
const CARD = WEB
  ? 'wui-card relative flex min-h-[130px] cursor-grab flex-col gap-1.5 rounded-sm border border-t-4 border-border bg-card px-3 py-2.5 text-card-foreground shadow-sm'
  : 'min-h-[120px] rounded-md border border-t-[3px] border-border bg-card p-2';
const CARD_TOP = WEB
  ? 'wui-card-top flex flex-row items-center justify-between text-muted-foreground'
  : 'mb-1 flex-row items-center gap-1.5';
const CARD_NUM = WEB
  ? 'wui-card-num'
  : 'flex-1 text-[11px] text-muted-foreground';
const OMITTED_TAG = WEB
  ? 'wui-nav-omitted flex-none rounded-sm border border-warning/50 px-1 text-[10px] tracking-wide text-warning'
  : 'text-[10px] font-bold text-destructive';
const CARD_HEADING = WEB
  ? 'wui-card-heading cursor-text font-bold uppercase [overflow-wrap:anywhere]'
  : 'mb-1 text-[13px] font-semibold text-card-foreground';
const CARD_SYNOPSIS = WEB
  ? 'wui-card-synopsis flex-1 cursor-text whitespace-pre-wrap [overflow-wrap:anywhere]'
  : 'text-xs';
const CARD_INPUT = WEB
  ? 'wui-card-input box-border w-full rounded border border-input bg-background px-1 text-foreground'
  : 'mb-1 rounded border border-input px-1.5 py-1 text-xs text-foreground';
const MOVE_GLYPH = 'text-[13px] text-muted-foreground';
const STEP_BUTTON = 'rounded bg-muted px-2 py-0.5';
const BAR_LABEL = 'text-xs text-muted-foreground';
/** The web's marks of a drag (editor.css): the card picked up, and the edge a drop would land on. */
const DRAG_MARKS = WEB
  ? {
      draggingClassName: 'wui-dragging',
      beforeClassName: 'wui-drop-before',
      afterClassName: 'wui-drop-after',
    }
  : undefined;

interface CardProps {
  id: string;
  label: string;
  heading: string;
  headingSpellCheck: boolean;
  synopsis: string;
  omitted: boolean;
  color: string | null;
  autoEdit: boolean;
  canPrev: boolean;
  canNext: boolean;
  onOpen(id: string): void;
  onHeading(id: string, value: string): void;
  onSynopsis(id: string, value: string): void;
  onAutoEditDone(id: string): void;
  onMove(id: string, delta: -1 | 1): void;
}

const Card = memo(function Card(p: CardProps) {
  const texts = useTexts();
  const [field, setField] = useState<'heading' | 'synopsis' | null>(
    p.autoEdit ? 'heading' : null
  );
  const [draft, setDraft] = useState(p.autoEdit ? p.heading : '');
  const begin = (f: 'heading' | 'synopsis') => {
    setDraft(f === 'heading' ? p.heading : p.synopsis);
    setField(f);
  };
  const commit = () => {
    const f = field;
    setField(null);
    if (p.autoEdit) p.onAutoEditDone(p.id);
    if (f === 'heading' && draft !== p.heading) p.onHeading(p.id, draft);
    if (f === 'synopsis' && draft !== p.synopsis) p.onSynopsis(p.id, draft);
  };
  const cancel = () => {
    setField(null);
    if (p.autoEdit) p.onAutoEditDone(p.id);
  };
  const open = () => p.onOpen(p.id);
  return (
    <ReorderItem
      id={p.id}
      // The web's cards are selected as `li[data-scene-id]`.
      testID={WEB ? undefined : 'card'}
      className={cn(
        CARD,
        // Web: the heading is struck through. React Native: the whole card is dimmed.
        p.omitted && (WEB ? 'wui-omitted' : 'opacity-[0.55]')
      )}
      {...DRAG_MARKS}
      // Not dragged while one of its fields is being edited.
      draggable={field === null}
      // A card has no `data-active`, the drag's own mark included.
      dropMarker={false}
      data={{ 'scene-id': p.id }}
      reveal={p.autoEdit}
      // The scene's own colour (data) on the top edge.
      dynamicStyle={p.color ? { borderTopColor: p.color } : undefined}
      // Web: a double-click opens the scene. React Native: a press on the card's body.
      onClick={WEB ? undefined : open}
      onDoubleClick={open}
    >
      <Box className={CARD_TOP}>
        <Text bare as='span' className={CARD_NUM} testID='card-number'>
          {p.label}
        </Text>
        {p.omitted ? (
          <Text bare as='span' className={OMITTED_TAG}>
            {texts.scenes.omitted}
          </Text>
        ) : null}
        {WEB ? null : (
          // React Native has no drag: move buttons.
          <>
            <Pressable
              className='px-1'
              testID='card-move-earlier'
              aria-label={texts.cards.moveEarlier}
              disabled={!p.canPrev}
              // The glyph dims itself.
              dimDisabled={false}
              onClick={pressOnly(() => p.onMove(p.id, -1))}
            >
              <Text bare className={cn(MOVE_GLYPH, !p.canPrev && 'opacity-30')}>
                ◀
              </Text>
            </Pressable>
            <Pressable
              className='px-1'
              testID='card-move-later'
              aria-label={texts.cards.moveLater}
              disabled={!p.canNext}
              dimDisabled={false}
              onClick={pressOnly(() => p.onMove(p.id, 1))}
            >
              <Text bare className={cn(MOVE_GLYPH, !p.canNext && 'opacity-30')}>
                ▶
              </Text>
            </Pressable>
          </>
        )}
      </Box>
      {field === 'heading' ? (
        // The bare field: its classes are its whole look, a click in it does not
        // open the card, and its text is selected (a new card's heading is typed over).
        <Input
          unstyled
          stopPressPropagation
          selectOnFocus
          className={CARD_INPUT}
          testID='card-heading-input'
          aria-label={texts.scenes.headingLabel}
          autoFocus
          spellCheck={p.headingSpellCheck}
          autoCorrect={WEB ? 'off' : undefined}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={fieldKeys(commit, cancel)}
        />
      ) : (
        <PressText
          className={cn(
            CARD_HEADING,
            WEB && p.omitted && 'line-through opacity-60'
          )}
          testID='card-heading'
          title={texts.scenes.editHeadingHint}
          // React Native cuts the heading after two lines; the web wraps it.
          numberOfLines={WEB ? undefined : 2}
          onPress={() => begin('heading')}
        >
          {p.heading || texts.scenes.untitled}
        </PressText>
      )}
      {field === 'synopsis' ? (
        <TextArea
          unstyled
          stopPressPropagation
          className={cn(
            CARD_INPUT,
            WEB ? 'wui-card-synopsis-input' : 'min-h-[64px]'
          )}
          testID='card-synopsis-input'
          aria-label={texts.scenes.synopsisLabel}
          autoFocus
          rows={4}
          spellCheck
          autoCorrect={WEB ? 'off' : undefined}
          value={draft}
          onChange={setDraft}
          onBlur={commit}
          onKeyDown={fieldKeys(commit, cancel, true)}
        />
      ) : (
        <PressText
          className={cn(
            CARD_SYNOPSIS,
            p.synopsis
              ? WEB
                ? 'text-card-foreground/80'
                : 'text-muted-foreground'
              : cn(WEB && 'wui-empty', 'italic text-muted-foreground')
          )}
          testID='card-synopsis'
          title={texts.scenes.editSynopsisHint}
          onPress={() => begin('synopsis')}
        >
          {p.synopsis || texts.scenes.addSynopsis}
        </PressText>
      )}
    </ReorderItem>
  );
});

export function IndexCards({
  host,
  cardsAcross = 4,
  onOpenScene,
  className,
}: IndexCardsProps) {
  const texts = useTexts();
  const scenes = useScenes(host);
  const [across, setAcross] = useState(() => clampAcross(cardsAcross));
  useEffect(() => setAcross(clampAcross(cardsAcross)), [cardsAcross]);
  const [autoEditId, setAutoEditId] = useState<string | null>(null);
  const hostRef = useRef(host);
  hostRef.current = host;
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const openRef = useRef(onOpenScene);
  openRef.current = onOpenScene;

  const onOpen = useCallback((id: string) => openRef.current?.(id), []);
  const onHeading = useCallback(
    (id: string, v: string) => void setHeadingText(hostRef.current, id, v),
    []
  );
  const onSynopsis = useCallback(
    (id: string, v: string) => void setSynopsis(hostRef.current, id, v),
    []
  );
  const onAutoEditDone = useCallback(
    (id: string) => setAutoEditId(cur => (cur === id ? null : cur)),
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
  const add = () => {
    const id = appendScene(hostRef.current, texts.cards.newSceneHeading);
    if (id) setAutoEditId(id);
  };

  const count = (
    <Text
      bare
      as='span'
      className={
        WEB
          ? 'wui-cards-count text-muted-foreground'
          : 'flex-1 text-xs text-muted-foreground'
      }
    >
      {plural(scenes.length, texts.cards.countOne, texts.cards.countOther)}
    </Text>
  );
  const grid = (
    <ReorderList
      as='ul'
      axis='x'
      // React Native: the cards bring their own move buttons, and each takes its share of a wrapping row.
      hideMoveButtons
      onReorder={onDrop}
      columns={across}
      columnClassName='p-1.5'
      className={WEB ? 'wui-cards-grid grid gap-3' : 'flex-row flex-wrap p-1.5'}
    >
      {scenes.map((s, i) => {
        const heading = host.model.element(s.id);
        return (
          <Card
            key={s.id}
            id={s.id}
            label={sceneLabel(s)}
            heading={s.headingText}
            headingSpellCheck={
              !!heading &&
              defaultSpellingPolicy.script(
                host.model.resolveStyle(heading.id).role
              )
            }
            synopsis={s.synopsis.plain}
            omitted={s.omitted}
            color={s.color}
            autoEdit={autoEditId === s.id}
            canPrev={i > 0}
            canNext={i + 1 < scenes.length}
            onOpen={onOpen}
            onHeading={onHeading}
            onSynopsis={onSynopsis}
            onAutoEditDone={onAutoEditDone}
            onMove={onMove}
          />
        );
      })}
    </ReorderList>
  );

  return (
    <Box
      as='section'
      className={cn(
        WEB
          ? 'wui-cards box-border h-full overflow-auto bg-muted px-4 pb-12 pt-3 text-[13px] leading-snug text-foreground'
          : 'flex-1',
        className
      )}
      aria-label={texts.cards.label}
      testID='index-cards'
    >
      <Box
        className={
          WEB
            ? 'wui-cards-bar mb-3 flex flex-row items-center gap-4'
            : 'flex-row items-center gap-3 border-b border-border p-2.5'
        }
      >
        {WEB ? (
          <Box as='label'>
            {texts.cards.across}{' '}
            <Select
              value={String(across)}
              onValueChange={v => setAcross(clampAcross(Number(v)))}
            >
              <SelectTrigger
                aria-label={texts.cards.across}
                testID='cards-across'
                className='inline-flex h-auto w-auto rounded border border-input bg-background px-1 py-0 text-foreground'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACROSS.map(n => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Box>
        ) : (
          // React Native: a − / ＋ stepper.
          <>
            <Text bare className={BAR_LABEL}>
              {texts.cards.across}
            </Text>
            <Pressable
              className={STEP_BUTTON}
              testID='cards-across-fewer'
              aria-label={texts.cards.fewerAcross}
              onClick={() => setAcross(n => clampAcross(n - 1))}
            >
              <Text bare className='text-sm text-foreground'>
                −
              </Text>
            </Pressable>
            <Text bare className={BAR_LABEL}>
              {across}
            </Text>
            <Pressable
              className={STEP_BUTTON}
              testID='cards-across-more'
              aria-label={texts.cards.moreAcross}
              onClick={() => setAcross(n => clampAcross(n + 1))}
            >
              <Text bare className='text-sm text-foreground'>
                ＋
              </Text>
            </Pressable>
          </>
        )}
        {count}
        <Pressable
          testID='add-card'
          aria-label={WEB ? undefined : texts.cards.add}
          className={
            WEB
              ? 'ml-auto cursor-pointer rounded border border-border bg-card px-3 py-[3px] text-card-foreground hover:bg-muted'
              : 'rounded-md bg-primary px-2.5 py-1.5'
          }
          onClick={add}
        >
          {WEB ? (
            texts.cards.add
          ) : (
            <Text
              bare
              className='text-xs font-semibold text-primary-foreground'
            >
              {texts.cards.add}
            </Text>
          )}
        </Pressable>
      </Box>
      {WEB ? grid : <ScrollArea className='flex-1'>{grid}</ScrollArea>}
    </Box>
  );
}
