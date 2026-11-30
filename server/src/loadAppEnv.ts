import 'dotenv/config';
import { execFileSync } from 'child_process';

/**
 * Variables de l'application pour les commandes lancées HORS de l'API
 * (tâche cron, Terminal cPanel) : sur o2switch, DATABASE_URL & co. ne sont
 * définies que dans cPanel → Setup Node.js App → « Environment variables »,
 * invisibles d'une tâche cron. On les relit via cloudlinux-selector (comme
 * deploy/maj-o2switch.sh). Ne remplace jamais une variable déjà définie
 * (server/.env ou environnement) ; sans cloudlinux-selector (en local) : rien.
 *
 * À importer AVANT ./db (qui lit DATABASE_URL au chargement).
 */
const APP_ROOT_SUFFIX = 'eventcenter-repo/server';

try {
  if (!process.env.DATABASE_URL) {
    const raw = execFileSync('cloudlinux-selector', ['get', '--json', '--interpreter', 'nodejs'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 20_000,
    });
    const json = JSON.parse(raw) as Record<string, unknown>;
    const data = (json.data ?? json.apps ?? json) as unknown;
    const list = (Array.isArray(data) ? data : Object.values(data as Record<string, unknown>)) as Record<string, unknown>[];
    const app = list.find((a) => String(a.app_root ?? a.appRoot ?? '').replace(/\/+$/, '').endsWith(APP_ROOT_SUFFIX));
    const env = (app?.env_vars ?? app?.envVars ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(env)) {
      if (process.env[k] === undefined && v !== null && v !== undefined) process.env[k] = String(v);
    }
  }
} catch {
  // Pas sur o2switch (développement local) ou commande indisponible : on garde .env.
}
