import type { CheckSession } from '@/engine/session';
import { useT } from './i18n/useT';
import { pendingConversions } from './state/conversions';
import type { ControllerState, SessionController } from './state/sessionController';

interface Props {
  controller: SessionController;
  state: ControllerState;
  session: CheckSession;
}

/**
 * The review panel's "Convert to Hindi" (#42): the action while the document has a romanised sentence, the run's
 * progress with Cancel, and "Accept all conversions" while conversions wait. Renders nothing for other documents.
 * Progress is not a live region: the announcer says the end.
 */
export function ConvertGroup({ controller, state, session }: Props) {
  const t = useT();
  const run = state.conversion;
  const available = controller.conversions.available();
  const pending = pendingConversions(session).length;
  if (!run && !available && pending === 0) return null;
  const progressText = run ? t.t('convert.progress', { done: run.done, total: run.total }) : '';

  return (
    <section className="ai-group" aria-label={t.t('convert.action')}>
      {run ? (
        <div className="ai-run">
          <div
            className="progress-bar"
            role="progressbar"
            aria-label={t.t('convert.action')}
            aria-valuemin={0}
            aria-valuemax={run.total}
            aria-valuenow={run.done}
            aria-valuetext={progressText}
          >
            <span style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
          </div>
          <span className="hint">{progressText}</span>
          <button onClick={() => controller.conversions.cancel()}>{t.t('ai.cancel')}</button>
        </div>
      ) : (
        <div className="actions">
          {available && <button onClick={() => controller.conversions.convertDocument()}>{t.t('convert.action')}</button>}
          {pending > 0 && <button onClick={() => controller.conversions.acceptAll()}>{t.t('convert.acceptAll')}</button>}
        </div>
      )}
    </section>
  );
}
