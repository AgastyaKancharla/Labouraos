import { StackedBars } from './StackedBars';

/**
 * A list of bars that shows EVERY row by name, biggest first, inside a box of fixed height that scrolls (owner, 27 Dec
 * 2026: "I want the names of the trades, and I don't want the graph section to get taller: I should be able to scroll up
 * and down inside the same section"). There is no "Other" row. The chart keeps the same height whether it has 5 rows or
 * 150. It is StackedBars with the scroll box turned on, so the hover box, the legend and the screen-reader table are the same.
 */
export function ScrollBars(props: React.ComponentProps<typeof StackedBars> & { noun: string }) {
  const { maxHeight = 220, ...rest } = props;
  return <StackedBars {...rest} maxHeight={maxHeight} />;
}
