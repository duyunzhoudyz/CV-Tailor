import { useEffect, useRef, useSyncExternalStore } from 'react';

export type AppRoute = 'landing' | 'studio' | 'ats';

const routeHashes: Record<AppRoute, string> = {
  landing: '#/',
  studio: '#/studio',
  ats: '#/ats',
};

function parseView(path: string): AppRoute | undefined {
  switch (path.replace(/\/+$/, '') || '/') {
    case '/': return 'landing';
    case '/studio': return 'studio';
    case '/ats': return 'ats';
  }
}

/** A top-level route hash takes precedence over server paths, including Pages repository prefixes. */
export function resolveAppRoute(location: Pick<Location, 'hash' | 'pathname'>): AppRoute {
  const hashPath = location.hash.slice(1).split('?', 1)[0];
  if (hashPath.startsWith('/')) {
    const route = parseView(hashPath);
    if (route) return route;
  }

  const pathname = location.pathname.replace(/^\/(?:cv-tailor|tailorcv)(?=\/|$)/i, '');
  return parseView(pathname) ?? 'landing';
}

export function navigateToRoute(route: AppRoute): void {
  if (typeof window !== 'undefined' && window.location.hash !== routeHashes[route]) {
    window.location.hash = routeHashes[route];
  }
}

function getAppRoute(): AppRoute {
  return typeof window === 'undefined' ? 'landing' : resolveAppRoute(window.location);
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

export function useAppRoute(): AppRoute {
  const route = useSyncExternalStore(subscribe, getAppRoute, () => 'landing' as const);
  const previousRoute = useRef(route);
  useEffect(() => {
    if (previousRoute.current === route) return;
    previousRoute.current = route;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [route]);
  return route;
}
