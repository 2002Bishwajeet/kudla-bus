// One-time banner on iOS outside the home screen, where Safari may clear the offline copy.
import { useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { dismissIosBanner, wantsIosBanner } from '../pwa';
import { IosShare } from './icons';

const withIcon = (text: string) => {
  const [before, after] = text.split('{icon}');
  return (
    <>
      {before}
      <IosShare />
      {after}
    </>
  );
};

export function IosBanner() {
  const [show, setShow] = useState(wantsIosBanner);
  if (!show) return null;
  return (
    <div class="banner">
      <p>{withIcon(t('pwa.iosInstall'))}</p>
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
