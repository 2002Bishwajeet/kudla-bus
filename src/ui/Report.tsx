import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { t } from '../i18n/t';
import { canEmail, correctionHref, correctionMailto, problem, type Correction, type ShownRide, type WorkerReport } from '../report';
import { clientId, REPORTS_URL, sendReport, type Outcome } from '../report-queue';
import { Flag } from './icons';
import { showSnackbar } from './Snackbar';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    addEventListener('online', on);
    addEventListener('offline', on);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', on);
    };
  }, []);
  return online;
}

/** A disclosure toggle's ref: it takes focus back when its panel closes from inside, as after sending. */
export function useToggleFocus(open: boolean) {
  const toggle = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) toggle.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return toggle;
}

const OUTCOME_MESSAGE: Record<Outcome, string> = { sent: 'report.sent', offline: 'report.queued', failed: 'report.failed' };

export const deliver = (report: WorkerReport): void =>
  void sendReport(report).then((outcome) => showSnackbar({ message: OUTCOME_MESSAGE[outcome] }));

export const shownRide = (data: NetworkData, route: string, stopIds: string[]): ShownRide => ({
  route,
  stops: stopIds.map((id) => data.stopById.get(id)!.name.en),
});

function ProblemReport({ report }: { report: Correction }) {
  const [open, setOpen] = useState(false);
  const toggle = useToggleFocus(open);
  const field = useId();
  const send = (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const text = String(new FormData(form).get('text')).trim();
    if (!text) {
      form.text.value = '';
      return void form.reportValidity();
    }
    deliver(problem(report, text, clientId()));
    setOpen(false);
  };
  return (
    <div class="report">
      <button ref={toggle} class="btn-text" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Flag />
        {t('report.wrongBus')}
      </button>
      {open && (
        <form class="here" onSubmit={send}>
          <label for={field}>{t('report.what')}</label>
          <textarea id={field} name="text" rows={3} maxLength={800} required />
          <button class="btn" type="submit">
            {t('report.send')}
          </button>
        </form>
      )}
    </div>
  );
}

export function WrongBus({ report }: { report: Correction }) {
  const online = useOnline();
  const hint = useId();
  if (REPORTS_URL) return <ProblemReport report={report} />;
  return (
    <div class="report">
      {online ? (
        <>
          <a class="btn-text" href={correctionHref(report)} target="_blank" rel="noopener">
            <Flag />
            {t('report.wrongBus')}
          </a>
          {canEmail && (
            <a class="btn-text" href={correctionMailto(report)}>
              {t('report.email')}
            </a>
          )}
        </>
      ) : (
        <>
          <button class="btn-text" type="button" disabled aria-describedby={hint}>
            <Flag />
            {t('report.wrongBus')}
          </button>
          <p id={hint} class="list-note">
            {t('report.offline')}
          </p>
        </>
      )}
    </div>
  );
}

export const DataNotice = ({ version }: { version: string }) => (
  <>
    {t('notice.data')}{' '}
    <a href={correctionHref({ shown: [], version })} target="_blank" rel="noopener">
      {t('notice.fix')}
    </a>
  </>
);
