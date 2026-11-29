import { useEffect, useRef, useState } from 'react';

/**
 * Cache des données du site public (« stale-while-revalidate ») :
 *   1. à l'ouverture, la dernière version connue (mémoire, sinon localStorage)
 *      s'affiche tout de suite — plus d'écran vide ni de re-téléchargement visible ;
 *   2. en parallèle, les données sont redemandées au serveur et remplacent
 *      la copie dès qu'elles arrivent (les changements de l'admin apparaissent
 *      donc au plus tard une seconde après l'ouverture).
 * Le stockage local est facultatif : navigation privée ou stockage plein,
 * tout fonctionne quand même (simplement sans copie entre deux visites).
 */

const PREFIX = 'etan-cache:v1:';
/** Au-delà, la copie locale est jugée trop vieille pour être montrée. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const memory = new Map<string, { at: number; data: unknown }>();

export function readCache<T>(key: string): T | undefined {
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < MAX_AGE_MS) return hit.data as T;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { at: number; data: T };
    if (!parsed || Date.now() - parsed.at > MAX_AGE_MS) return undefined;
    memory.set(key, parsed);
    return parsed.data;
  } catch {
    return undefined;
  }
}

export function writeCache<T>(key: string, data: T): void {
  const entry = { at: Date.now(), data };
  memory.set(key, entry);
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(entry));
  } catch {
    // Stockage plein : on fait de la place en retirant les copies du cache, puis on abandonne.
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith(PREFIX)) localStorage.removeItem(k);
      }
    } catch {
      /* stockage indisponible */
    }
  }
}

/**
 * Données mises en cache par clé. `loading` n'est vrai que s'il n'y a ni
 * copie en cache ni réponse du serveur ; `refresh()` redemande les données.
 * Toute réponse du serveur (même « introuvable » = null) remplace la copie :
 * un événement désactivé ne reste pas visible. Le fetcher LÈVE une erreur en
 * cas de problème réseau / serveur : la copie en cache est alors conservée.
 */
export function useCachedQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
): { data: T | undefined; loading: boolean; refresh: () => void } {
  const [data, setData] = useState<T | undefined>(() => (key ? readCache<T>(key) : undefined));
  const [loading, setLoading] = useState<boolean>(() => !!key && readCache<T>(key) === undefined);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!key) return undefined;
    let active = true;
    const cached = readCache<T>(key);
    if (cached !== undefined) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    fetcherRef.current()
      .then((fresh) => {
        if (!active) return;
        // Données identiques à la copie : rien ne change à l'écran (pas de re-rendu,
        // pas d'animation rejouée).
        const same = cached !== undefined && JSON.stringify(cached) === JSON.stringify(fresh);
        writeCache(key, fresh);
        if (!same) setData(fresh);
      })
      .catch(() => {
        /* hors ligne : on garde la copie en cache */
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [key, tick]);

  return { data, loading, refresh: () => setTick((t) => t + 1) };
}
