# Mise à jour du 18 décembre 2026 — events.etan237.com

Version : commit `7963a41` (branche `main`, poussée sur GitHub).
À appliquer **sur la version en ligne du 15 décembre** (dossier `2026-12-15-2/`). Le paquet contient tout le site.
**Aucune migration de base**, aucune nouvelle dépendance serveur, l'API ne change pas (seul le site change).
Paquet léger (≈ 2 Mo) : les musiques déjà sur le serveur sont conservées par le script.

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** (contient tout ce qui suit) |
| `maj-o2switch.sh` | Script de mise à jour (sauvegardes, fichiers, dépendances, redémarrage, vérifications ; garde les musiques) |
| `1-site.zip` | Site compilé (sans les musiques) → `~/eventcenter-repo/dist` |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` (inchangée) |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées : rien de nouveau) |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change

**Message « Le serveur est momentanément indisponible… » en utilisation normale** (retour du 17/12).

Cause : o2switch (Passenger) arrête et relance l'application plusieurs fois par jour (`~/logs/node-app.log`) ;
une action faite pendant une relance échouait au bout de ≈ 4 s.

- **Admin et site public** : l'action est réessayée automatiquement pendant **≈ 15 s** (3 essais : 1,5 s, 4 s,
  9 s) au lieu de ≈ 4 s. Une relance passe inaperçue : l'action aboutit simplement un peu plus tard.
- Rien d'autre ne change.

---

## 2. Mise à jour

1. cPanel → **Gestionnaire de fichiers** : vider le dossier `~/maj`.
2. Y envoyer **`eventcenter-COMPLET.zip`**, puis clic droit → **Extract**.
3. cPanel → **Terminal** :

   ```bash
   cd ~/maj && bash maj-o2switch.sh
   ```

   À l'étape 3/8 : **« ✓ Musiques conservées (10 fichiers) »**. Les avertissements de l'étape 4/8
   (`SESSION_SECRET non lisible ici…`) sont normaux : appuyer sur Entrée.
4. **Tâche cron du contrôle de vie : passer de 5 à 2 minutes** (une seule fois) — cPanel → **Tâches Cron** →
   **Modifier** la ligne `*/5 * * * * curl -s -o /dev/null https://events.etan237.com/api/health` → Minute = `*/2`.
   Résultat attendu dans `crontab -l` :

   ```
   */2 * * * * curl -s -o /dev/null https://events.etan237.com/api/health
   ```

   La tâche de minuit (sites expirés) ne change pas.

---

## 3. Vérifications après la mise en ligne (5 minutes)

| # | Vérification | Attendu |
|---|---|---|
| 1 | `https://events.etan237.com/api/health` | `{"ok":true,"db":true,…}` |
| 2 | Terminal : `crontab -l` | Ligne `*/2 * * * * curl … /api/health` |
| 3 | Admin : Invités, Tables, placement à table, envoi des pass | Fonctionne comme avant |
| 4 | Le lendemain : `curl -s https://events.etan237.com/api/health` plusieurs fois dans la journée | `uptime` qui grandit (l'application n'est plus relancée sans cesse) |
| 5 | Si le message réapparaît : `grep -v "disconnect long-running" ~/logs/node-app.log \| tail -60` + heure de l'erreur | À envoyer pour analyse |

---

## 4. En cas de problème

- **Site blanc ou erreur 503 persistante** : cPanel → Setup Node.js App → **Restart**, puis lire la fin de
  `~/logs/node-app.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
