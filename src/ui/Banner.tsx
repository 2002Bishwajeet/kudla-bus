// One-time banner on iOS outside the home screen, where Safari may clear the offline copy.
import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { dismissIosBanner, wantsIosBanner } from '../pwa';
import { IosShare } from './icons';
import { Phrase } from './Phrase';

export function IosBanner() {
  const [show, setShow] = useState(wantsIosBanner);
  if (!show) return null;
  return (
    <div class="banner">
      <p>
        <Phrase text={t('pwa.iosInstall')} slot="icon">
          <IosShare />
        </Phrase>
      </p>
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
