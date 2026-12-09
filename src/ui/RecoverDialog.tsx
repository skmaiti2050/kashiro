import { Dialog } from './Dialog';
import { useT } from './i18n/useT';
import { whenChanged } from './RecentReviews';
import type { RecoveryRow } from './state/sessionController';

interface Props {
  rows: RecoveryRow[];
  onRecover(key: string): void;
  onDiscard(key: string): void;
  /** Later, and Escape: the copies stay for the next launch. */
  onLater(): void;
}

/** "Recover unsaved work": the copies a crash left, newest first, each with Recover and Discard. */
export function RecoverDialog({ rows, onRecover, onDiscard, onLater }: Props) {
  const t = useT();
  return (
    <Dialog title={t.t('recovery.title')} className="recover" onClose={onLater}>
      <ul className="recover-list">
        {rows.map((row) => (
          <li key={row.key}>
            <span className="recover-name">{row.name}</span> <span className="hint">{t.t('recovery.saved', { time: whenChanged(t, row.updated) })}</span>
            {row.problem && <p role="alert">{t.format(row.problem)}</p>}
            <div className="actions">
              {/* Nothing to recover when the file is gone; a changed file can still be recovered. */}
              {row.problem?.key !== 'recovery.fileMissing' && (
                <button className="primary" aria-label={t.t('recovery.recoverNamed', { name: row.name })} onClick={() => onRecover(row.key)}>
                  {t.t('recovery.recover')}
                </button>
              )}
              <button aria-label={t.t('recovery.discardNamed', { name: row.name })} onClick={() => onDiscard(row.key)}>
                {t.t('recovery.discard')}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="actions end">
        <button onClick={onLater}>{t.t('recovery.later')}</button>
      </div>
    </Dialog>
  );
}
