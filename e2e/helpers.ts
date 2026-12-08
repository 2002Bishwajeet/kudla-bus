import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Network } from '../src/types';

export const read = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
export const en = read<Record<string, string>>('src/i18n/en.json');
export const net = read<Network>('public/data/network.json');
export const fill = (key: string, vars: Record<string, string | number>) =>
  en[key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
export const prefix = (key: string) => new RegExp('^' + en[key].split('{')[0]);
export const plate = (number: string) => fill('route.plate', { number });
export const stopName = (id: string) => net.stops.find((s) => s.id === id)!.name.en;

/** The service bus stand at State Bank, Hampankatta. */
export const BUS_STAND = { latitude: 12.86317, longitude: 74.83735 };
/** Bengaluru: far from every Mangalore stop. */
export const FAR_AWAY = { latitude: 12.9716, longitude: 77.5946 };
export const STATE_BANK = 'state-bank';
export const KAIKAMBA = 'katipalla-kaikamba';
export const planUrl = (from: string, to: string) => `./#/plan?to=stop:${to}&from=stop:${from}`;

export const cards = (page: Page) => page.getByRole('main').getByRole('article');
export const searchDialog = (page: Page) => page.getByRole('dialog', { name: en['search.hint'] });
export const planEnd = (page: Page, key: 'plan.from' | 'plan.to') =>
  page.getByRole('button', { name: new RegExp(`^${en[key]}`) });

/** Types a stop's name into the open search and picks that stop. */
export async function chooseStop(page: Page, id: string) {
  await searchDialog(page).getByRole('searchbox', { name: en['search.hint'] }).fill(stopName(id));
  await searchDialog(page)
    .getByRole('region', { name: en['search.stops'] })
    .getByRole('button')
    .filter({ hasText: stopName(id) })
    .first()
    .click();
}

/** Opens the From or To search on Plan and picks a stop. */
export async function pickStop(page: Page, key: 'plan.from' | 'plan.to', id: string) {
  await planEnd(page, key).click();
  await chooseStop(page, id);
}

/** Preact runs effects after the next frame; wait for them, and any render they cause. */
export const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))));

export const serviceWorkerReady = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));

/** First visit: the worker installs and precaches; it controls the page from the next load. */
export async function controlledByServiceWorker(page: Page) {
  await serviceWorkerReady(page);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}
