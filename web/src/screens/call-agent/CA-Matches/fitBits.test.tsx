import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DistanceBig, FitLine, type Fit } from './fitBits';

const fit: Fit = { why: ['Same work', 'Salary fits', '6.2 km', 'Day shift'], missing: [], salaryNearMiss: false, distanceKm: 6.2, tier: 'same', ask: [] };

describe('the distance on a person row (owner, 26 Dec 2026)', () => {
  it('shows the server wording big, and says what kind it is', () => {
    render(<DistanceBig distance={{ kind: 'exact', km: 6.2, text: '6.2 km straight line' }} />);
    expect(screen.getByTestId('distance')).toHaveTextContent('6.2 km straight line');
    expect(screen.getByTestId('distance')).toHaveAttribute('data-kind', 'exact');
  });

  it('an area-centre pin and an unknown pin are shown as the server worded them', () => {
    render(
      <>
        <DistanceBig distance={{ kind: 'area', km: 6.2, text: 'about 6 km (his area to the shop)' }} />
        <DistanceBig distance={{ kind: 'unknown', km: null, text: 'Distance not known, ask his area' }} />
      </>,
    );
    const [area, unknown] = screen.getAllByTestId('distance');
    expect(area).toHaveTextContent('about 6 km (his area to the shop)');
    expect(unknown).toHaveTextContent('Distance not known, ask his area');
    expect(unknown).toHaveAttribute('data-kind', 'unknown');
  });

  it('the fit line puts the big distance first and drops the small km fact so it is not said twice', () => {
    render(<FitLine fit={fit} distance={{ kind: 'exact', km: 6.2, text: '6.2 km straight line' }} />);
    expect(screen.getByTestId('distance')).toHaveTextContent('6.2 km straight line');
    expect(screen.queryByText(/Salary fits · Day shift/)).toBeInTheDocument();
    expect(screen.queryByText(/6\.2 km(?! straight)/)).not.toBeInTheDocument();
  });

  it('an older server with no distance leaves the line as it was', () => {
    render(<FitLine fit={fit} />);
    expect(screen.queryByTestId('distance')).not.toBeInTheDocument();
    expect(screen.getByText(/Salary fits · 6\.2 km · Day shift/)).toBeInTheDocument();
  });
});
