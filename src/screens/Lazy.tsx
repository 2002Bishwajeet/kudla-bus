import type { FunctionComponent } from 'preact';
import { useLoad } from '../data';
import { t } from '../i18n/t';
import { EmptyState } from '../ui/EmptyState';
import { Loading } from '../ui/Loading';

/** A screen loaded on first visit; a chunk that fails to load (offline, or gone after a deploy) offers a retry. */
export function lazy<P extends object>(load: () => Promise<FunctionComponent<P>>): FunctionComponent<P> {
  return function LazyScreen(props: P) {
    const chunk = useLoad(load);
    if (chunk.status === 'ready') return <chunk.data {...props} />;
    if (chunk.status === 'loading') return <Loading />;
    return (
      <div class="page">
        <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={chunk.retry} />
      </div>
    );
  };
}

export const LazyPrivacy = lazy(() => import('./Privacy').then((m) => m.Privacy));
export const LazySettings = lazy(() => import('./Settings').then((m) => m.Settings));
