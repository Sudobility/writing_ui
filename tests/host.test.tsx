import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Pressable, Text } from '@sudobility/ui/components';
import {
  DEFAULT_WRITING_TEXTS,
  Icon,
  fill,
  mergeTexts,
  plural,
  useNavigation,
  useNotify,
  useTexts,
  type IconComponent,
} from '../src';
import { renderWithHost } from './render';

function Probe() {
  const texts = useTexts();
  const notify = useNotify();
  const nav = useNavigation();
  return (
    <>
      <Text as='span'>{texts.cards.add}</Text>
      <Text as='span'>{nav.href('/scripts')}</Text>
      <Text as='span'>{nav.canNavigate ? 'can' : 'cannot'}</Text>
      <Icon name='more' className='h-4' />
      <Pressable testID='go' onClick={e => nav.go('/scripts', e)}>
        <Text as='span'>go</Text>
      </Pressable>
      <Pressable
        testID='notify'
        onClick={() => notify('Saved', 'Done', 'success' as never)}
      >
        <Text as='span'>notify</Text>
      </Pressable>
    </>
  );
}

describe('WritingUiProvider', () => {
  it('works without a provider, on the defaults', () => {
    render(<Probe />);
    expect(screen.getByText('Add card')).toBeTruthy();
    expect(screen.getByText('/scripts')).toBeTruthy();
    expect(screen.getByText('cannot')).toBeTruthy();
    expect(screen.getByText('⋯')).toBeTruthy();
    fireEvent.click(screen.getByTestId('go'));
    fireEvent.click(screen.getByTestId('notify'));
  });

  it('hands the host texts, icons, links and toasts to components', () => {
    const navigate = vi.fn();
    const notify = vi.fn();
    const More: IconComponent = () => <Text as='span'>MORE</Text>;
    renderWithHost(<Probe />, {
      texts: { cards: { add: 'Ajouter une fiche' } },
      icons: { more: More },
      href: path => `/fr${path}`,
      navigate,
      notify,
    });
    expect(screen.getByText('Ajouter une fiche')).toBeTruthy();
    expect(screen.getByText('/fr/scripts')).toBeTruthy();
    expect(screen.getByText('can')).toBeTruthy();
    expect(screen.getByText('MORE')).toBeTruthy();
    fireEvent.click(screen.getByTestId('go'));
    expect(navigate).toHaveBeenCalledWith('/scripts');
    fireEvent.click(screen.getByTestId('notify'));
    expect(notify).toHaveBeenCalledWith('Saved', 'Done', 'success');
  });
});

describe('texts', () => {
  it('merges overrides per group and keeps the other defaults', () => {
    const merged = mergeTexts({ navigator: { empty: 'Rien' } });
    expect(merged.navigator.empty).toBe('Rien');
    expect(merged.navigator.omitScene).toBe(
      DEFAULT_WRITING_TEXTS.navigator.omitScene
    );
    expect(merged.cards).toBe(DEFAULT_WRITING_TEXTS.cards);
    expect(mergeTexts(undefined)).toBe(DEFAULT_WRITING_TEXTS);
  });

  it('fills placeholders and picks the plural', () => {
    expect(fill('{name} · column {column}', { name: 'Video', column: 1 })).toBe(
      'Video · column 1'
    );
    expect(fill('{missing}', {})).toBe('{missing}');
    expect(plural(1, '{count} card', '{count} cards')).toBe('1 card');
    expect(plural(3, '{count} card', '{count} cards')).toBe('3 cards');
  });
});
