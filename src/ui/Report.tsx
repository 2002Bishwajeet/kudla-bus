import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { problem, type Correction, type WorkerReport } from '../report';
import { clientId, sendReport, type Outcome } from '../report-queue';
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

const OUTCOME_MESSAGE: Record<Outcome, string> = { sent: 'report.sent', queued: 'report.queued', failed: 'report.failed' };

export const deliver = (report: WorkerReport): void =>
  void sendReport(report).then((outcome) => showSnackbar({ message: OUTCOME_MESSAGE[outcome] }));

export const WrongBus = ({ report }: { report: Correction }) => (
  <Report label="report.wrongBus" toReport={(text, client) => problem(report, text, client)} />
);

interface ReportProps {
  label: string;
  toReport: (text: string, clientId: string) => WorkerReport;
}

export function Report({ label, toReport }: ReportProps) {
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
    deliver(toReport(text, clientId()));
    setOpen(false);
  };
  return (
    <div class="report">
      <button ref={toggle} class="btn-text" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Flag />
        {t(label)}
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
