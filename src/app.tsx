import { useEffect, useState } from 'preact/hooks';
import { useNetwork } from './data';
import { getLang, setLang, t, type Lang } from './i18n/t';
import { applyUpdate, startPwa } from './pwa';
import { syncThemeColor } from './themeColor';
import { back, useRoute, type AppRoute } from './router';
import { Nearby } from './screens/Nearby';
import { Plan } from './screens/Plan';
import { Routes } from './screens/Routes';
import { Settings } from './screens/Settings';
import { ArrowBack, DirectionsBus, NearMe, Route, Settings as SettingsIcon } from './ui/icons';
import { IosBanner } from './ui/Banner';
import { Loading } from './ui/Loading';
import { RoofEdge } from './ui/RoofEdge';
import { SnackbarHost, showSnackbar } from './ui/Snackbar';

const BRAND = 'Kudla Bus';

const TABS = [
  { name: 'nearby', label: 'nav.nearby', Icon: NearMe },
  { name: 'plan', label: 'nav.plan', Icon: Route },
  { name: 'routes', label: 'nav.routes', Icon: DirectionsBus },
] as const;

// Which tab a screen belongs to, and where its back button goes on a cold deep link.
const PARENT: Partial<Record<AppRoute['name'], AppRoute>> = {
  route: { name: 'routes', params: {} },
  trip: { name: 'plan', params: {} },
  settings: { name: 'nearby', params: {} },
};

export function App() {
  const route = useRoute();
  const net = useNetwork();
  const [lang, setLangState] = useState(getLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => scrollTo(0, 0), [route]);
  useEffect(syncThemeColor, []);
  useEffect(
    () =>
      startPwa(() =>
        showSnackbar({ message: t('pwa.updated'), actionLabel: t('action.reload'), onAction: applyUpdate, sticky: true }),
      ),
    [],
  );

  const changeLang = (l: Lang) => {
    setLang(l);
    setLangState(l);
  };

  const parent = PARENT[route.name];
  const tab = parent && route.name !== 'settings' ? parent.name : route.name;
  const title =
    route.name === 'settings'
      ? t('nav.settings')
      : route.name === 'trip'
        ? t('nav.trip')
        : route.name === 'route'
          ? (net.status === 'ready' && net.data.routeById.get(route.params.id)?.number) || route.params.id
          : BRAND;

  useEffect(() => {
    document.title = title === BRAND ? BRAND : `${title} · ${BRAND}`;
  }, [title]);

  // Route detail and trip get their screens in later issues; until then only their app bar shows.
  const Screen = route.name === 'nearby' ? Nearby : route.name === 'plan' ? Plan : route.name === 'routes' ? Routes : null;
  const body =
    route.name === 'settings' ? (
      <Settings lang={lang} onLang={changeLang} net={net} />
    ) : net.status === 'error' ? (
      <div class="placeholder">
        <RoofEdge class="roof-field" />
        <p>{t('state.offlineFirst')}</p>
        <button class="btn" type="button" onClick={net.retry}>
          {t('action.retry')}
        </button>
      </div>
    ) : net.status === 'ready' && Screen ? (
      <Screen />
    ) : Screen ? (
      <Loading />
    ) : null;

  return (
    <>
      <header class="top-app-bar">
        <div class="top-app-bar-row">
          {parent && (
            <button class="icon-btn" type="button" aria-label={t('action.back')} onClick={() => back(parent)}>
              <ArrowBack />
            </button>
          )}
          <h1>{title}</h1>
          {route.name !== 'settings' && (
            <a class="icon-btn" href="#/settings" aria-label={t('nav.settings')}>
              <SettingsIcon />
            </a>
          )}
        </div>
        <RoofEdge />
      </header>
      <main class="shell-main" aria-busy={net.status === 'loading' && route.name !== 'settings'}>
        <IosBanner />
        {body}
      </main>
      <nav class="nav-bar">
        {TABS.map(({ name, label, Icon }) => (
          <a class="nav-item" key={name} href={`#/${name}`} aria-current={tab === name ? 'page' : undefined}>
            <span class="nav-indicator">
              <Icon />
            </span>
            {t(label)}
          </a>
        ))}
      </nav>
      <SnackbarHost />
    </>
  );
}
