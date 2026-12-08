import { useEffect, useRef, useState } from 'preact/hooks';
import { useNetwork } from './data';
import { getLang, setLang, t, type Lang } from './i18n/t';
import { autoDownloadOfflineMap } from './map/offline';
import { lastFix } from './location';
import { applyUpdate, startPwa } from './pwa';
import { syncThemeColor } from './themeColor';
import { back, useRoute, type AppRoute } from './router';
import { Nearby } from './screens/Nearby';
import { Plan } from './screens/Plan';
import { RouteDetail } from './screens/RouteDetail';
import { Routes } from './screens/Routes';
import { SearchView } from './screens/SearchView';
import { Settings } from './screens/Settings';
import { Trip } from './screens/Trip';
import { IosBanner } from './ui/Banner';
import { BRAND, BrandMark } from './ui/BrandMark';
import { ArrowBack, Search, Settings as SettingsIcon } from './ui/icons';
import { Loading } from './ui/Loading';
import { Rail, type RailProps } from './ui/Rail';
import { RoutePlate } from './ui/RoutePlate';
import { SnackbarHost, showSnackbar } from './ui/Snackbar';
import { TwoPane, useWide } from './ui/TwoPane';

// Which tab a screen belongs to, and where its back button goes on a cold deep link.
const PARENT: Partial<Record<AppRoute['name'], AppRoute>> = {
  route: { name: 'routes', params: {} },
  trip: { name: 'plan', params: {} },
  settings: { name: 'nearby', params: {} },
};

export function App() {
  const route = useRoute();
  const net = useNetwork();
  const wide = useWide();
  const [lang, setLangState] = useState(getLang);
  const [searching, setSearching] = useState(false);
  const searchBar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => scrollTo(0, 0), [route]);
  useEffect(syncThemeColor, []);
  useEffect(autoDownloadOfflineMap, []);
  useEffect(
    () =>
      startPwa(() =>
        showSnackbar({ message: 'pwa.updated', actionLabel: 'action.reload', onAction: applyUpdate, sticky: true }),
      ),
    [],
  );

  const changeLang = (l: Lang) => {
    setLang(l);
    setLangState(l);
  };

  const parent = PARENT[route.name];
  const tab = parent && route.name !== 'settings' ? parent.name : route.name;
  const routeNumber =
    route.name === 'route'
      ? (net.status === 'ready' && net.data.routeById.get(route.params.id)?.number) || route.params.id
      : '';
  const heading = route.name === 'settings' ? t('nav.settings') : route.name === 'trip' ? t('nav.trip') : routeNumber;

  useEffect(() => {
    document.title = heading ? `${heading} · ${BRAND}` : BRAND;
  }, [heading]);

  const rail: RailProps = wide
    ? { title: <BrandMark />, tab, wide }
    : {
        start: parent && (
          <button class="icon-btn" type="button" aria-label={t('action.back')} onClick={() => back(parent)}>
            <ArrowBack />
          </button>
        ),
        title: routeNumber ? <RoutePlate number={routeNumber} size="large" /> : heading || <BrandMark />,
        end: route.name !== 'settings' && (
          <a class="icon-btn" href="#/settings" aria-label={t('nav.settings')}>
            <SettingsIcon />
          </a>
        ),
        tab,
        wide,
      };

  const openSearch = () => setSearching(true);
  const closeSearch = () => {
    setSearching(false);
    searchBar.current?.focus();
  };
  const search = (
    <button class="search-bar" type="button" ref={searchBar} onClick={openSearch}>
      <Search />
      <span>{t('search.hint')}</span>
    </button>
  );

  const routeId = route.name === 'route' ? route.params.id : undefined;
  const body =
    route.name === 'settings' ? (
      <Settings lang={lang} onLang={changeLang} net={net} />
    ) : net.status === 'error' ? (
      <div class="page">
        <div class="card empty">
          <p>{t('state.offlineFirst')}</p>
          <button class="btn" type="button" onClick={net.retry}>
            {t('action.retry')}
          </button>
        </div>
      </div>
    ) : net.status !== 'ready' ? (
      <Loading />
    ) : route.name === 'routes' || routeId ? (
      wide ? (
        <TwoPane
          list={<Routes data={net.data} selected={routeId} />}
          detail={
            routeId && (
              <RouteDetail id={routeId} data={net.data}>
                <RoutePlate number={routeNumber} size="large" />
              </RouteDetail>
            )
          }
          selected={routeId}
          empty={t('pane.route')}
        />
      ) : routeId ? (
        <RouteDetail id={routeId} data={net.data} />
      ) : (
        <Routes data={net.data} />
      )
    ) : route.name === 'plan' ? (
      <Plan wide={wide} />
    ) : route.name === 'trip' ? (
      <Trip data={net.data} />
    ) : null;

  return (
    <>
      {route.name === 'nearby' && net.status === 'ready' ? (
        <Nearby
          data={net.data}
          rail={rail}
          search={search}
          onSearch={openSearch}
          selected={wide ? route.params.stop : undefined}
        />
      ) : (
        <>
          <Rail {...rail}>{wide && search}</Rail>
          <main class="shell-main" aria-busy={net.status === 'loading' && route.name !== 'settings'}>
            <IosBanner />
            {body}
          </main>
        </>
      )}
      {searching && net.status === 'ready' && <SearchView data={net.data} near={lastFix()} onClose={closeSearch} />}
      <SnackbarHost />
    </>
  );
}
