import type { Period } from '../../../../lib/period';
import { Section2Agents } from './Section2Agents';
import { Section3StaffDay } from './Section3StaffDay';
import { Section4Vacancies } from './Section4Vacancies';
import { Section5Interviews } from './Section5Interviews';
import { Section6Money } from './Section6Money';
import { Section7Field } from './Section7Field';
import { Section8Quality } from './Section8Quality';
import './home.css';

/** CEO Home sections 2 to 8, below section 1. One date filter at the top drives them all (each says what is "right now"). */
export function HomeSections({ period }: { period: Period }) {
  return (
    <div className="h-home" data-testid="home-sections">
      <Section2Agents period={period} />
      <Section3StaffDay period={period} />
      <Section4Vacancies period={period} />
      <Section5Interviews period={period} />
      <Section6Money period={period} />
      <Section7Field period={period} />
      <Section8Quality period={period} />
    </div>
  );
}
