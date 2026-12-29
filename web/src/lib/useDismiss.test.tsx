import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { useDismiss } from './useDismiss';

function Drop({ name, children }: { name: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div ref={ref}>
      <button type="button" onClick={() => setOpen((v) => !v)}>{name}</button>
      {open && (
        <div data-testid={`panel-${name}`}>
          <label><input type="checkbox" checked={ticked} onChange={() => setTicked(!ticked)} />tick {name}</label>
          {children}
        </div>
      )}
    </div>
  );
}

function Go() {
  const navigate = useNavigate();
  // A keyboard-free, pointer-free page change (a redirect, the Back button).
  return <button type="button" onClick={() => navigate('/next')}>go</button>;
}

const show = () =>
  render(
    <MemoryRouter>
      <Drop name="one" />
      <Drop name="two" />
      <Drop name="outer"><Drop name="inner" /></Drop>
      <p>elsewhere</p>
      <Go />
    </MemoryRouter>,
  );
const panel = (name: string) => screen.queryByTestId(`panel-${name}`);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('useDismiss', () => {
  it('shuts on a mouse or finger down outside, and keeps what was ticked', async () => {
    show();
    for (const pointerType of ['mouse', 'touch']) {
      await press('one');
      fireEvent.pointerDown(screen.getByText('elsewhere'), { pointerType });
      expect(panel('one')).not.toBeInTheDocument();
    }
    await press('one');
    await userEvent.click(screen.getByLabelText('tick one'));
    expect(panel('one')).toBeInTheDocument();
    await userEvent.click(screen.getByText('elsewhere'));
    await press('one');
    expect(screen.getByLabelText('tick one')).toBeChecked();
  });

  it('shuts on Escape', async () => {
    show();
    await press('one');
    await userEvent.keyboard('{Escape}');
    expect(panel('one')).not.toBeInTheDocument();
  });

  it('keeps only one open, even when the second is opened without a pointer', async () => {
    show();
    await press('one');
    fireEvent.click(screen.getByRole('button', { name: 'two' }));
    expect(panel('one')).not.toBeInTheDocument();
    expect(panel('two')).toBeInTheDocument();
  });

  it('a list inside a panel does not shut the panel, and Escape shuts the list first', async () => {
    show();
    await press('outer');
    await press('inner');
    expect(panel('outer')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(panel('inner')).not.toBeInTheDocument();
    expect(panel('outer')).toBeInTheDocument();
  });

  it('shuts when the page changes', async () => {
    show();
    await press('one');
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    expect(panel('one')).not.toBeInTheDocument();
  });
});
