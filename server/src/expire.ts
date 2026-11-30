// Variables de Setup Node.js App (tâche cron) : avant ./db.
import './loadAppEnv';
import { pool } from './db';

/**
 * Désactivation automatique des sites dont le délai d'accès est dépassé.
 *
 * Un site est « expiré » quand (même règle que l'accès public, policies.ts) :
 *  - sa date de fin d'accès (access_end) est passée ;
 *  - ou, sans date de fin, 14 jours après la date de sa dernière étape.
 * Le public n'y a déjà plus accès ; cette tâche le passe en plus en
 * « inactif » (is_active = false) pour que l'admin le voie clairement.
 * Pour rouvrir un site : repousser sa date de fin d'accès PUIS le réactiver
 * (sinon il serait de nouveau désactivé au passage suivant).
 *
 * Lancée :
 *  - par l'API, au démarrage puis toutes les heures (index.ts) ;
 *  - à la main ou par une tâche cron : npm run expire (-- --dry-run pour seulement lister).
 */

const EXPIRED_WHERE = `
  w.is_active = true
  and (
    (w.access_end is not null and w.access_end < now())
    or (
      w.access_end is null
      and exists (select 1 from wedding_events e where e.wedding_id = w.id and e.date is not null)
      and now() > (select max(e.date) from wedding_events e where e.wedding_id = w.id) + interval '14 days'
    )
  )
`;

export interface ExpiredSite {
  id: string;
  slug: string;
  name: string;
}

/** Désactive les sites expirés (ou les liste seulement avec dryRun). */
export async function deactivateExpiredSites(dryRun = false): Promise<ExpiredSite[]> {
  const sql = dryRun
    ? `select w.id, w.slug, w.name from weddings w where ${EXPIRED_WHERE} order by w.slug`
    : `update weddings w set is_active = false, updated_at = now() where ${EXPIRED_WHERE} returning w.id, w.slug, w.name`;
  const { rows } = await pool.query<ExpiredSite>(sql);
  return rows;
}

/** Tâche répétée dans l'API : au démarrage, puis toutes les heures. */
export function scheduleExpiry(everyMs = 60 * 60 * 1000): void {
  const run = () =>
    deactivateExpiredSites()
      .then((rows) => {
        if (rows.length) console.log(`[expire] ${rows.length} site(s) désactivé(s) : ${rows.map((r) => r.slug).join(', ')}`);
      })
      .catch((e) => console.error('[expire]', e instanceof Error ? e.message : e));
  run();
  // unref : ne retient pas le process (arrêt propre de Passenger / des tests).
  setInterval(run, everyMs).unref();
}

if (require.main === module) {
  (async () => {
    const dryRun = process.argv.includes('--dry-run');
    try {
      const rows = await deactivateExpiredSites(dryRun);
      const stamp = new Date().toLocaleString('fr-FR');
      if (rows.length === 0) console.log(`${stamp} — aucun site expiré.`);
      else {
        console.log(`${stamp} — ${rows.length} site(s) ${dryRun ? 'à désactiver (simulation, rien modifié)' : 'désactivé(s)'} :`);
        for (const r of rows) console.log(`  - ${r.slug} (${r.name})`);
      }
    } catch (e) {
      console.error(`[expire] ${e instanceof Error ? e.message : String(e)}`);
      process.exitCode = 1;
    } finally {
      await pool.end();
    }
  })();
}
