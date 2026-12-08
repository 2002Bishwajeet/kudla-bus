// One-time M3 banner on iOS outside the home screen, where Safari may clear the offline copy.
import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { dismissIosBanner, wantsIosBanner } from '../pwa';

export function IosBanner() {
  const [show, setShow] = useState(wantsIosBanner);
  if (!show) return null;
  return (
    <div class="banner" style={{ margin: '8px 16px 0' }}>
      <p>{t('pwa.iosInstall')}</p>
      <button
        class="btn-text"
        type="button"
        onClick={() => {
          dismissIosBanner();
          setShow(false);
        }}
      >
        {t('action.gotIt')}
      </button>
    </div>
  );
}
