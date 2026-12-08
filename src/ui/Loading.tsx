import { t } from '../i18n/t';

export function Loading() {
  return (
    <div class="loading">
      <span class="loading-bar" aria-hidden="true" />
      <p>{t('state.loading')}</p>
    </div>
  );
}
