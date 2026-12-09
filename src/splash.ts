import SIZES from './splash-sizes.json';

/** iOS reads startup images from the head when the app is added to the home screen; adding them late keeps them out of the shell budget. */
export function addSplashLinks() {
  for (const [width, height, ratio] of SIZES) {
    for (const scheme of ['light', 'dark']) {
      const link = document.createElement('link');
      link.rel = 'apple-touch-startup-image';
      link.media = `(device-width: ${width / ratio}px) and (device-height: ${height / ratio}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`;
      link.href = `${import.meta.env.BASE_URL}splash/${width}x${height}-${scheme}.png`;
      document.head.append(link);
    }
  }
}
