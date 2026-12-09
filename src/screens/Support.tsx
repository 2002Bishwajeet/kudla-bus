import en from '../i18n/support/en.json';
import hi from '../i18n/support/hi.json';
import kn from '../i18n/support/kn.json';
import { addStrings, t } from '../i18n/t';
import { COFFEE, SPONSORS, UPI_ID, UPI_LINK, UPI_QR } from '../support';
import { showSnackbar } from '../ui/Snackbar';
import type { Heading } from './About';
import './support.css';

addStrings({ en, kn, hi });

async function copyUpiId() {
  try {
    await navigator.clipboard.writeText(UPI_ID);
    showSnackbar({ message: 'support.copied' });
  } catch {
    showSnackbar({ message: 'support.copyFailed' });
  }
}

export function Support({ wide, heading: H }: { wide: boolean; heading: Heading }) {
  const showQr = wide && !matchMedia('(pointer: coarse)').matches;
  return (
    <section class="support">
      <H class="list-header">{t('support.title')}</H>
      <p class="list-note">{t('support.note')}</p>
      {showQr ? (
        <>
          <img class="support-qr" src={import.meta.env.BASE_URL + UPI_QR} width={180} height={180} alt={t('support.qr')} />
          <p class="list-note">{t('support.scan')}</p>
        </>
      ) : (
        <a class="btn support-upi" href={UPI_LINK}>
          {t('support.upi')}
        </a>
      )}
      <p class="list-note support-id">
        <span>{UPI_ID}</span>
        <button class="btn-text" type="button" onClick={copyUpiId}>
          {t('support.copy')}
        </button>
      </p>
      <div class="list">
        <a class="list-item" href={SPONSORS} target="_blank" rel="noopener">
          {t('support.sponsor')}
        </a>
        <a class="list-item" href={COFFEE} target="_blank" rel="noopener">
          {t('support.coffee')}
        </a>
      </div>
    </section>
  );
}
