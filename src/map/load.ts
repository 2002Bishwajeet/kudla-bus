import { showUpdateSnackbar } from '../ui/Snackbar';

export async function loadMap(load: () => Promise<typeof import('./index')> = () => import('./index')) {
  try {
    return await load();
  } catch {
    showUpdateSnackbar();
  }
}
