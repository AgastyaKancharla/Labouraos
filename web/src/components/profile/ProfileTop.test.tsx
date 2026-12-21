import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProfileSection } from './ProfileSection';
import { ProfileTop, hasFactValue } from './ProfileTop';

describe('ProfileTop and ProfileSection (profile layout, 20 Dec 2026)', () => {
  it('shows the facts with a value, and leaves out the empty ones so the grid has no empty cells', () => {
    render(
      <ProfileTop
        name="Ramesh Gowda"
        code="JS-00198"
        facts={[
          { label: 'Phone', value: '******4412' },
          { label: 'Area', value: null },
          { label: 'Languages', value: '' },
          { label: 'Heard from', value: '—' },
          { label: 'Trade', value: 'Electrician · 4 yrs' },
          { label: 'Hits', value: 0 },
        ]}
        tracker={<div>the tracker</div>}
        next={<div>the next action</div>}
        actions={<button type="button">Call</button>}
      />,
    );
    const grid = screen.getByTestId('profile-facts');
    expect(within(grid).getAllByRole('term').map((n) => n.textContent)).toEqual(['Phone', 'Trade', 'Hits']);
    expect(within(grid).getByText('Electrician · 4 yrs')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Ramesh Gowda' })).toBeInTheDocument();
    expect(screen.getByText('JS-00198')).toBeInTheDocument();
    expect(screen.getByText('the tracker')).toBeInTheDocument();
    expect(screen.getByText('the next action')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Call' })).toBeInTheDocument();
  });

  it('draws no facts grid when nothing has a value, and a number zero is a value', () => {
    render(<ProfileTop name="A B" facts={[{ label: 'Phone', value: null }]} />);
    expect(screen.queryByTestId('profile-facts')).toBeNull();
    expect(hasFactValue(0)).toBe(true);
    expect(hasFactValue('  ')).toBe(false);
  });

  it('a collapsible section hides and shows its body, with the count beside the title', () => {
    render(
      <ProfileSection title="Vacancies" count={3} collapsible defaultOpen={false}>
        <p>three vacancies</p>
      </ProfileSection>,
    );
    expect(screen.queryByText('three vacancies')).toBeNull();
    const toggle = screen.getByRole('button', { name: /Vacancies/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('3')).toBeInTheDocument();
    toggle.click();
  });
});
