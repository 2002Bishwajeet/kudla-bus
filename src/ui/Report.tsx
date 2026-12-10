import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { haptic } from '../haptics';
import { t } from '../i18n/t';
import { noLongerRuns, problem, type Correction, type WorkerReport } from '../report';
import { clientId, sendReport, type Outcome } from '../report-queue';
import { ModalSheet } from './BottomSheet';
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

/** An element's ref that takes focus when `step` changes and the focused control went with it, as when a panel closes after sending. */
export function useRefocus<T extends HTMLElement>(step: unknown) {
  const el = useRef<T>(null);
  const was = useRef(step);
  useEffect(() => {
    if (was.current !== step && document.activeElement === document.body) el.current?.focus();
    was.current = step;
  }, [step]);
  return el;
}

const OUTCOME_MESSAGE: Record<Outcome, string> = { sent: 'report.sent', queued: 'report.queued', failed: 'report.failed' };

export const deliver = (report: WorkerReport): void =>
  void sendReport(report).then((outcome) => {
    const done = outcome !== 'failed';
    if (done) haptic();
    showSnackbar({ message: OUTCOME_MESSAGE[outcome], done });
  });

export const WrongBus = ({ report, beside }: { report: Correction; beside?: ComponentChildren }) => (
  <Report label="report.wrongBus" toReport={(text, client) => problem(report, text, client)} beside={beside} />
);

export function NoLongerRuns({ route, number }: { route: string; number: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="btn-text" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {t('report.gone')}
      </button>
      {open && (
        <ModalSheet id="gone-title" title={t('report.goneAsk', { number })} onClose={() => setOpen(false)}>
          <ReportForm label="report.note" optional toReport={(note, client) => noLongerRuns(route, note, client)} onSent={() => setOpen(false)} />
        </ModalSheet>
      )}
    </>
  );
}

interface ReportFormProps {
  toReport: (text: string, clientId: string) => WorkerReport;
  onSent: () => void;
  label?: string;
  optional?: boolean;
  children?: ComponentChildren;
}

export function ReportForm({ toReport, onSent, label = 'report.what', optional = false, children }: ReportFormProps) {
  const field = useId();
  const send = (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const input = form.text as HTMLTextAreaElement;
    const text = input.value.trim();
    if (!text && !optional) {
      input.value = '';
      return void form.reportValidity();
    }
    deliver(toReport(text, clientId()));
    onSent();
  };
  return (
    <form class="here" onSubmit={send}>
      {children}
      <label for={field}>{t(label)}</label>
      <textarea id={field} name="text" rows={3} maxLength={800} required={!optional} />
      <button class="btn" type="submit">
        {t('report.send')}
      </button>
    </form>
  );
}

interface ReportProps {
  label: string;
  toReport: ReportFormProps['toReport'];
  beside?: ComponentChildren;
  children?: ComponentChildren;
}

export function Report({ label, toReport, beside, children }: ReportProps) {
  const [open, setOpen] = useState(false);
  const toggle = useRefocus<HTMLButtonElement>(open);
  return (
    <div class="report">
      <button ref={toggle} class="btn-text" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Flag />
        {t(label)}
      </button>
      {beside}
      {open && (
        <ReportForm toReport={toReport} onSent={() => setOpen(false)}>
          {children}
        </ReportForm>
      )}
    </div>
  );
}
