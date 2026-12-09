import { Pool } from 'pg';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Jamais d'attente infinie : une base momentanément injoignable donne une
  // erreur claire en quelques secondes (le site réessaie), au lieu d'une
  // requête bloquée qu'o2switch finit par couper en « 503 ».
  connectionTimeoutMillis: 8_000,
  // Requête SQL anormalement longue : arrêtée côté Postgres.
  statement_timeout: 20_000,
  // Connexions inactives fermées après 30 s (o2switch coupe les connexions dormantes).
  idleTimeoutMillis: 30_000,
  max: 10,
});

pool.on('error', (err) => {
  // Une connexion inactive du pool part en erreur : ne doit jamais crasher le process.
  console.error('[db] erreur de connexion inattendue', err);
});
