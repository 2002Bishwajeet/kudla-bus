import type { FunctionComponent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/t';
import { EmptyState } from '../ui/EmptyState';
import { Loading } from '../ui/Loading';

/** A screen loaded on first visit; a chunk that fails to load (offline, or gone after a deploy) offers a retry. */
export function lazy<P extends object>(load: () => Promise<FunctionComponent<P>>): FunctionComponent<P> {
  return function LazyScreen(props: P) {
    const [Screen, setScreen] = useState<FunctionComponent<P>>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (failed) return;
      let live = true;
      load().then(
        (s) => live && setScreen(() => s),
        () => live && setFailed(true),
      );
      return () => {
        live = false;
      };
    }, [failed]);
    if (Screen) return <Screen {...props} />;
    if (!failed) return <Loading />;
    return (
      <div class="page">
        <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={() => setFailed(false)} />
      </div>
    );
  };
}

export const LazyPrivacy = lazy(() => import('./Privacy').then((m) => m.Privacy));
export const LazySettings = lazy(() => import('./Settings').then((m) => m.Settings));
