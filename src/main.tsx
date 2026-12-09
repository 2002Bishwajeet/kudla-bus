import { render } from 'preact';
import { App } from './app';
import { getLang, loadLang } from './i18n/t';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

loadLang(getLang())
  .catch(() => {})
  .then(() => render(<App />, document.getElementById('app')!));
import('./splash').then((m) => m.addSplashLinks());
