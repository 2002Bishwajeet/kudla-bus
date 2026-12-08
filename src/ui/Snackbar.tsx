// "Updated, tap to reload". Mounted once in the shell; mounting it registers the service worker.
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { applyUpdate, startPwa, tripActive } from '../pwa';

export function UpdateSnackbar() {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => startPwa(() => setWaiting(true)), []);

  // Hidden mid-trip; the shell re-renders on every navigation, so it shows once the trip ends.
  if (!waiting || tripActive()) return null;
  return (
    <div class="snackbar" role="status">
      <span>{t('pwa.updated')}</span>
      <button class="btn-text" type="button" onClick={applyUpdate}>
        {t('action.reload')}
      </button>
    </div>
  );
}
