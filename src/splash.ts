import SIZES from './splash-sizes.json';

export const splashLinks = () =>
  SIZES.flatMap(([width, height, ratio]) =>
    (['light', 'dark'] as const).map((scheme) => ({
      media: `(device-width: ${width / ratio}px) and (device-height: ${height / ratio}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`,
      href: `splash/${width}x${height}-${scheme}.png`,
    })),
  );

/** iOS reads startup images from the head when the app is added to the home screen; adding them late keeps them out of the shell budget (#235). */
export function addSplashLinks() {
  for (const { media, href } of splashLinks()) {
    const link = document.createElement('link');
    link.rel = 'apple-touch-startup-image';
    link.media = media;
    link.href = import.meta.env.BASE_URL + href;
    document.head.append(link);
  }
}
