/** Public files share Vite's deployment base on root hosts and project sites. */
export function publicAsset(path: string): string {
  const base = import.meta.env?.BASE_URL || '/';
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\/+/, '')}`;
}
