import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { RecoverDialog } from '@/ui/RecoverDialog';
import { msg } from '@/ui/i18n/message';
import type { RecoveryRow } from '@/ui/state/sessionController';

const ROWS: RecoveryRow[] = [
  { key: 'k2', name: 'newer.txt', updated: '2026-12-09T10:00:00Z', problem: null },
  { key: 'k1', name: 'older.txt', updated: '2026-12-08T09:00:00Z', problem: msg('recovery.fileMissing') },
];

function setup() {
  const handlers = { onRecover: vi.fn(), onDiscard: vi.fn(), onLater: vi.fn() };
  render(<RecoverDialog rows={ROWS} {...handlers} />);
  return handlers;
}

describe('Recover unsaved work dialog', () => {
  it('lists the rows in the order given, newest first, under the title', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Recover unsaved work' })).toBeTruthy();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('newer.txt');
    expect(items[1].textContent).toContain('older.txt');
    expect(items[0].textContent).toMatch(/saved /);
  });

  it('Recover and Discard act on their own row', () => {
    const { onRecover, onDiscard } = setup();
    const [first, second] = screen.getAllByRole('listitem');
    fireEvent.click(within(first).getByRole('button', { name: /Recover/ }));
    expect(onRecover).toHaveBeenCalledWith('k2');
    fireEvent.click(within(second).getByRole('button', { name: /Discard/ }));
    expect(onDiscard).toHaveBeenCalledWith('k1');
  });

  it('Later and Escape both leave the copies for next time', () => {
    const { onLater } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onLater).toHaveBeenCalledTimes(2);
  });

  it('offers no Recover for a missing file, but still does for a changed one', () => {
    const rows: RecoveryRow[] = [
      { key: 'gone', name: 'gone.txt', updated: '2026-12-09T10:00:00Z', problem: msg('recovery.fileMissing') },
      { key: 'moved', name: 'moved.txt', updated: '2026-12-08T10:00:00Z', problem: msg('recovery.fileChanged') },
    ];
    render(<RecoverDialog rows={rows} onRecover={vi.fn()} onDiscard={vi.fn()} onLater={vi.fn()} />);
    const [gone, moved] = screen.getAllByRole('listitem');
    expect(within(gone).queryByRole('button', { name: /Recover/ })).toBeNull();
    expect(within(gone).getByRole('button', { name: /Discard/ })).toBeTruthy();
    expect(within(moved).getByRole('button', { name: /Recover/ })).toBeTruthy();
  });

  it('shows a row’s problem text', () => {
    setup();
    expect(screen.getByText('The file is no longer there.')).toBeTruthy();
  });
});
