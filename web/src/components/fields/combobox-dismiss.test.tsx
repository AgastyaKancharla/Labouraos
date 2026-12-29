import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderScreen, signInAs } from '../../test/utils';
import { SearchPopup } from './TextField';

const options = [{ value: 'a', label: 'Hebbal' }, { value: 'b', label: 'Jayanagar' }];

describe('the searchable list shuts like a drop-down', () => {
  const show = async () => {
    signInAs('ceo');
    renderScreen(
      <>
        <SearchPopup ariaLabel="Area" options={options} onPick={() => {}} />
        <SearchPopup ariaLabel="Trade" options={options} onPick={() => {}} />
        <p>elsewhere</p>
      </>,
      { portal: 'ceo', path: '/ceo' },
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Area' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  };

  it('on a finger down outside, with the box still focused (a phone does not always blur it)', async () => {
    await show();
    fireEvent.pointerDown(screen.getByText('elsewhere'), { pointerType: 'touch' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('stays open for a press inside, shuts on Escape, and another list replaces it', async () => {
    await show();
    fireEvent.pointerDown(screen.getByRole('option', { name: 'Hebbal' }).parentElement!);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Area' }));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Trade' }));
    expect(screen.getAllByRole('listbox')).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Area' })).toHaveAttribute('aria-expanded', 'false');
  });
});
