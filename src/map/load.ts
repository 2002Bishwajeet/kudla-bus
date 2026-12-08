import { showUpdateSnackbar } from '../ui/Snackbar';

/**
 * The map chunk is not precached and its file name changes with every build, so a shell from before
 * a deploy asks for a file that is gone. Resolves to nothing after offering the update.
 */
export async function loadMap(load: () => Promise<typeof import('./index')> = () => import('./index')) {
  try {
    return await load();
  } catch {
    showUpdateSnackbar();
  }
}
