import { useRef, useState } from 'react';
import { AlertTriangle, Check, Download, FileSpreadsheet, Loader2, UploadCloud, X } from 'lucide-react';
import { readSheet } from 'read-excel-file/browser';
import { db } from '../lib/db';
import type { Guest, WeddingEvent, TablePlan } from '../types/database';
import { DEFAULT_COUNTRY_CODES, formatPhone, normalizePhone, phoneKey } from '../lib/phone';

/**
 * Invités → « Importer (Excel) » : lit un fichier .xlsx (ou .csv), montre un
 * aperçu ligne par ligne (erreurs, doublons ignorés), puis crée les invités.
 *
 * Colonnes reconnues (1re ligne, majuscules et accents indifférents) :
 *   Nom (obligatoire) · Prénom · Téléphone · Accompagnants (ou Places) ·
 *   Catégorie · Étapes (noms séparés par des virgules ; vide = toutes).
 */

interface Category { id: string; label: string }

interface ParsedRow {
  line: number;
  name: string;
  phone: string | null;
  plus_ones: number;
  category: string | null;
  invited_events: string[];
  /** Colonne « Table » telle qu'écrite (affichage), vide si aucune. */
  tableName: string;
  /** Tables demandées : un nom pour toutes ses étapes, ou un nom par étape. */
  tableSpecs: TableSpec[];
  warnings: string[];
  error: string | null;
  duplicate: boolean;
}

const norm = (v: string) =>
  v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Colonne → champ, d'après l'en-tête. */
function columnOf(header: string): keyof typeof COLS | null {
  const h = norm(header);
  const entries = Object.entries(COLS) as [keyof typeof COLS, string[]][];
  // D'abord le titre exact, puis un titre qui commence par le mot (« Téléphone WhatsApp »).
  for (const [key, names] of entries) if (names.includes(h)) return key;
  for (const [key, names] of entries) if (names.some((n) => h.startsWith(`${n} `))) return key;
  return null;
}
const COLS = {
  name: ['nom', 'nom complet', 'invite', 'nom et prenom', 'name'],
  firstName: ['prenom', 'prenoms', 'first name'],
  phone: ['telephone', 'tel', 'numero', 'whatsapp', 'phone', 'portable', 'mobile'],
  plusOnes: ['accompagnants', 'accompagnant', 'plus ones', 'plus one'],
  places: ['places', 'nombre de places', 'personnes'],
  category: ['categorie', 'groupe', 'category'],
  events: ['etapes', 'etape', 'evenements', 'invite a', 'convie a', 'events'],
  table: ['table', 'tables', 'nom de table', 'nom de la table', 'n de table', 'n table', 'numero de table', 'table n'],
};

/** Numéro d'une cellule : Cameroun ou étranger (règles dans lib/phone.ts). */
export function importPhone(raw: string, defaultCountry: string): { phone: string | null; warning: string | null } {
  const r = normalizePhone(raw, defaultCountry);
  if (r.error !== null) return { phone: null, warning: `numéro « ${raw} » ignoré : ${r.error.replace(/\.$/, '')}` };
  return { phone: r.phone || null, warning: null };
}

/** Lecture d'un CSV simple (séparateur « ; » ou « , », guillemets gérés). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
};

/**
 * Table demandée dans la colonne « Table » :
 *  - eventId = null : « Table 1 » → la table de ce nom dans chaque étape où l'invité est convié ;
 *  - eventId = id   : « Dot: Table 1 » → la table de ce nom pour cette étape seulement.
 */
export interface TableSpec {
  eventId: string | null;
  name: string;
}

const cleanTableName = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * Lit la cellule « Table » : « Table 1 », ou « Dot: Table 1, Mairie: Table 5 »
 * (séparateurs , ; ou |). Une étape inconnue ou non conviée donne un avertissement.
 */
export function parseTableCell(raw: string, events: WeddingEvent[], invited: string[]): { specs: TableSpec[]; warnings: string[] } {
  const text = raw.trim();
  if (!text) return { specs: [], warnings: [] };
  if (!text.includes(':')) return { specs: [{ eventId: null, name: cleanTableName(text) }], warnings: [] };
  const specs: TableSpec[] = [];
  const warnings: string[] = [];
  for (const part of text.split(/[,;|]/).map((x) => x.trim()).filter(Boolean)) {
    const i = part.indexOf(':');
    const step = i >= 0 ? part.slice(0, i).trim() : '';
    const name = cleanTableName(i >= 0 ? part.slice(i + 1) : part);
    if (!name) {
      warnings.push(`table manquante après « ${step} : »`);
      continue;
    }
    if (!step) {
      specs.push({ eventId: null, name });
      continue;
    }
    const ev = events.find((e) => norm(e.name) === norm(step));
    if (!ev) {
      warnings.push(`étape « ${step} » inconnue (colonne Table)`);
      continue;
    }
    if (!invited.includes(ev.id)) {
      warnings.push(`non convié(e) à « ${ev.name} » : table « ${name} » ignorée`);
      continue;
    }
    // Une table par étape : la première indiquée.
    const first = specs.find((x) => x.eventId === ev.id);
    if (first) warnings.push(`plusieurs tables pour « ${ev.name} » : seule « ${first.name} » est gardée`);
    else specs.push({ eventId: ev.id, name });
  }
  return { specs, warnings };
}

/**
 * Tables où asseoir un invité d'après ses demandes :
 *  - « Dot: Table 1 » : la « Table 1 » de la Dot, sinon une « Table 1 » générale ; aucune → à créer dans la Dot ;
 *  - « Table 1 » seul : la « Table 1 » générale si elle existe (valable pour toutes les étapes), sinon la
 *    « Table 1 » de chaque étape où il est convié ; si « Table 1 » n'existe que dans des étapes où il n'est
 *    pas convié → aucune (unreachable), jamais de doublon ; si elle n'existe nulle part → à créer (générale).
 */
export function resolveSeats(
  invited: string[],
  specs: TableSpec[],
  tables: TablePlan[],
): { seats: TablePlan[]; missing: TableSpec[]; unreachable: TableSpec[] } {
  const seats = new Map<string, TablePlan>();
  const missing: TableSpec[] = [];
  const unreachable: TableSpec[] = [];
  for (const spec of specs) {
    const same = tables.filter((t) => norm(t.name) === norm(spec.name));
    const general = same.find((t) => !t.event_id);
    if (spec.eventId) {
      const t = same.find((x) => x.event_id === spec.eventId) ?? general;
      if (t) seats.set(t.id, t);
      else missing.push(spec);
      continue;
    }
    if (general) {
      seats.set(general.id, general);
      continue;
    }
    if (same.length === 0) {
      missing.push(spec);
      continue;
    }
    // Une seule table par étape (la première si deux tables portent le même nom).
    const perEvent = new Map<string, TablePlan>();
    for (const t of same) if (t.event_id && invited.includes(t.event_id) && !perEvent.has(t.event_id)) perEvent.set(t.event_id, t);
    if (perEvent.size === 0) unreachable.push(spec);
    for (const t of perEvent.values()) seats.set(t.id, t);
  }
  return { seats: [...seats.values()], missing, unreachable };
}

/**
 * Tables à créer pour tout le fichier : d'abord les tables générales (nom seul),
 * puis les tables d'étape qui manquent encore (une « Dot: Table 1 » réutilise une
 * « Table 1 » générale créée par une autre ligne). Une par (étape, nom), première
 * écriture rencontrée (« Table 1 » plutôt que « table 1 »).
 */
export function tablesToCreate(rows: { invited: string[]; specs: TableSpec[] }[], tables: TablePlan[]): TableSpec[] {
  const pick = (plan: TablePlan[], onlyGeneral: boolean) => {
    const out = new Map<string, TableSpec>();
    for (const r of rows) {
      for (const m of resolveSeats(r.invited, r.specs, plan).missing) {
        if ((m.eventId === null) === onlyGeneral && !out.has(specKey(m))) out.set(specKey(m), m);
      }
    }
    return [...out.values()];
  };
  const fake = (m: TableSpec, i: number) => ({ id: `new-${i}-${specKey(m)}`, name: m.name, event_id: m.eventId }) as TablePlan;
  const generals = pick(tables, true);
  const steps = pick([...tables, ...generals.map(fake)], false);
  return [...generals, ...steps];
}

const specKey = (s: TableSpec) => `${s.eventId ?? ''}|${norm(s.name)}`;

export function parseGuestRows(
  table: string[][],
  events: WeddingEvent[],
  categories: Category[],
  existing: Guest[],
  defaultCountry = '237',
): { rows: ParsedRow[]; missingName: boolean } {
  const headerIndex = table.findIndex((r) => r.some((c) => columnOf(c) === 'name'));
  if (headerIndex < 0) return { rows: [], missingName: true };
  const header = table[headerIndex].map((c) => columnOf(c));
  const col = (r: string[], key: keyof typeof COLS) => {
    const i = header.indexOf(key);
    return i >= 0 ? (r[i] ?? '').trim() : '';
  };
  // Doublon : même nom et mêmes 9 derniers chiffres (quel que soit le format enregistré).
  const key = (name: string, phone: string | null) => `${norm(name)}|${phoneKey(phone)}`;
  const seen = new Set(existing.map((g) => key(g.name, g.phone)));
  const eventByName = new Map(events.map((e) => [norm(e.name), e.id]));
  const allEvents = events.map((e) => e.id);

  const rows: ParsedRow[] = [];
  table.slice(headerIndex + 1).forEach((r, k) => {
    if (r.every((c) => !c.trim())) return;
    const line = headerIndex + k + 2;
    const warnings: string[] = [];
    const first = col(r, 'firstName');
    const name = [first, col(r, 'name')].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const { phone, warning } = importPhone(col(r, 'phone'), defaultCountry);
    if (warning) warnings.push(warning);

    let plus = 0;
    const po = col(r, 'plusOnes');
    const pl = col(r, 'places');
    if (po) plus = Number(po.replace(',', '.'));
    else if (pl) plus = Number(pl.replace(',', '.')) - 1;
    if (!Number.isFinite(plus) || plus < 0) {
      warnings.push(`accompagnants « ${po || pl} » ignoré`);
      plus = 0;
    }
    plus = Math.min(20, Math.floor(plus));

    let category: string | null = null;
    const catRaw = col(r, 'category');
    if (catRaw) {
      category = categories.find((c) => norm(c.label) === norm(catRaw))?.id ?? null;
      if (!category) warnings.push(`catégorie « ${catRaw} » inconnue (laissée vide)`);
    }

    let invited = allEvents;
    const evRaw = col(r, 'events');
    if (evRaw && !['toutes', 'tous', 'tout'].includes(norm(evRaw))) {
      invited = [];
      for (const part of evRaw.split(/[,;/+]| et /i).map((x) => x.trim()).filter(Boolean)) {
        const id = eventByName.get(norm(part));
        if (id) invited.push(id);
        else warnings.push(`étape « ${part} » inconnue`);
      }
    }

    const error = !name ? 'nom manquant' : name.length > 120 ? 'nom trop long' : null;
    const k2 = key(name, phone);
    const duplicate = !error && seen.has(k2);
    if (!error) seen.add(k2);
    const tableName = col(r, 'table').replace(/\s+/g, ' ').trim();
    const cell = parseTableCell(tableName, events, invited);
    warnings.push(...cell.warnings);
    rows.push({ line, name, phone, plus_ones: plus, category, invited_events: invited, tableName, tableSpecs: cell.specs, warnings, error, duplicate });
  });
  return { rows, missingName: false };
}

export default function GuestImportModal({
  weddingId,
  events,
  categories,
  existing,
  tables,
  onImported,
  onClose,
}: {
  weddingId: string;
  events: WeddingEvent[];
  categories: Category[];
  existing: Guest[];
  /** Tables déjà créées (colonne « Table » du fichier). */
  tables: TablePlan[];
  /** created : invités créés ; summary : phrase de bilan (tables comprises). */
  onImported: (created: Guest[], summary: string) => void;
  onClose: () => void;
}) {
  // Tables absentes du plan : créées (table « Générale », sans étape) si coché.
  const [createTables, setCreateTables] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  // Tableau lu (gardé pour relire les numéros si l'indicatif par défaut change).
  const [table, setTable] = useState<string[][] | null>(null);
  const [defaultCountry, setDefaultCountry] = useState('237');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const toImport = (rows ?? []).filter((r) => !r.error && !r.duplicate);
  // Simulation de l'import : tables qui seront créées, puis places de chaque ligne.
  const plannedNew = tablesToCreate(toImport.map((r) => ({ invited: r.invited_events, specs: r.tableSpecs })), tables);
  const newTables = plannedNew.length;
  const simulated = [...tables, ...(createTables ? plannedNew.map((m, i) => ({ id: `new-${i}`, name: m.name, event_id: m.eventId }) as TablePlan) : [])];
  const seatsOf = (r: ParsedRow) => resolveSeats(r.invited_events, r.tableSpecs, simulated);
  const evLabel = (id: string | null) => (id ? events.find((e) => e.id === id)?.name ?? '?' : '');
  const skipped = (rows ?? []).length - toImport.length;

  async function read(file: File | undefined) {
    if (!file) return;
    setError('');
    setRows(null);
    setFileName(file.name);
    try {
      let table: string[][];
      if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
        table = parseCsv(await file.text());
      } else if (/\.xlsx$/i.test(file.name)) {
        const data = await readSheet(file);
        table = data.map((r) => r.map(cellText));
      } else {
        setError('Format non pris en charge : utilisez un fichier Excel .xlsx (ou .csv). Les anciens .xls sont à réenregistrer en .xlsx.');
        return;
      }
      setTable(table);
      const parsed = parseGuestRows(table, events, categories, existing, defaultCountry);
      if (parsed.missingName) {
        setError('Colonne « Nom » introuvable : la première ligne doit contenir les titres de colonnes (Nom, Téléphone…).');
        return;
      }
      if (parsed.rows.length === 0) {
        setError('Aucun invité trouvé dans le fichier.');
        return;
      }
      if (parsed.rows.length > 1000) {
        setError('Plus de 1000 lignes : découpez le fichier en plusieurs parties.');
        return;
      }
      setRows(parsed.rows);
    } catch {
      setError('Fichier illisible. Vérifiez qu\'il s\'agit bien d\'un classeur Excel (.xlsx) ou d\'un CSV.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /**
   * Colonne « Table » : assied chaque invité créé à la table de ce nom, pour
   * chaque étape à laquelle il est convié (une table par étape), ou à la table
   * « Générale » de ce nom. Les tables absentes sont créées si l'option est cochée.
   * Renvoie la fin de la phrase de bilan.
   */
  async function seatImported(created: Guest[]): Promise<string> {
    // Les invités sont créés dans l'ordre des lignes : created[i] ↔ toImport[i].
    const wanted = created
      .map((g, i) => ({ guest: g, specs: toImport[i]?.tableSpecs ?? [] }))
      .filter((x) => x.specs.length > 0);
    if (wanted.length === 0) return '';
    const plan = [...tables];
    const toCreate = tablesToCreate(wanted.map((w) => ({ invited: w.guest.invited_events ?? [], specs: w.specs })), plan);
    let createdTables = 0;
    if (toCreate.length && createTables) {
      let pos = plan.reduce((m, t) => Math.max(m, t.position ?? 0), 0);
      const { data, error } = await db
        .from<TablePlan>('tables_plan')
        .insert(toCreate.map((m) => ({ wedding_id: weddingId, name: m.name, event_id: m.eventId, capacity: null, position: ++pos })))
        .select('*');
      if (error) throw new Error(`Tables : ${error.message}`);
      const list = (Array.isArray(data) ? data : data ? [data] : []) as TablePlan[];
      plan.push(...list);
      createdTables = list.length;
    }
    const rowsToInsert: { table_id: string; guest_id: string }[] = [];
    let skipped = 0;
    for (const { guest, specs } of wanted) {
      const { seats } = resolveSeats(guest.invited_events ?? [], specs, plan);
      if (seats.length === 0) skipped++;
      for (const t of seats) rowsToInsert.push({ table_id: t.id, guest_id: guest.id });
    }
    for (let i = 0; i < rowsToInsert.length; i += 200) {
      const { error } = await db.from('table_assignments').insert(rowsToInsert.slice(i, i + 200));
      if (error) throw new Error(`Placement à table : ${error.message}`);
    }
    const seatedGuests = new Set(rowsToInsert.map((r) => r.guest_id)).size;
    const parts = [`, ${seatedGuests} placé(s) à table`];
    if (createdTables) parts.push(`${createdTables} table(s) créée(s)`);
    if (skipped) parts.push(`${skipped} sans table (table introuvable ou non conviés à son étape)`);
    return parts.join(' ; ');
  }

  async function run() {
    if (toImport.length === 0) return;
    setBusy(true);
    setError('');
    setProgress(0);
    const created: Guest[] = [];
    try {
      for (let i = 0; i < toImport.length; i += 200) {
        const chunk = toImport.slice(i, i + 200).map((r) => ({
          wedding_id: weddingId,
          name: r.name,
          phone: r.phone,
          plus_ones: r.plus_ones,
          category: r.category,
          invited_events: r.invited_events,
        }));
        const { data, error } = await db.from<Guest>('guests').insert(chunk).select('*');
        if (error) throw new Error(error.message);
        // Une seule ligne envoyée : l'API renvoie l'invité seul, pas une liste.
        const list = Array.isArray(data) ? data : data ? [data] : [];
        created.push(...(list as Guest[]));
        setProgress(Math.min(toImport.length, i + chunk.length));
      }
      const seated = await seatImported(created);
      onImported(created, `${created.length} invité(s) importé(s)${seated}`);
    } catch (e) {
      setError(`${e instanceof Error ? e.message : 'Import impossible'}${created.length ? ` (${created.length} invité(s) déjà importé(s))` : ''}`);
      if (created.length) onImported(created, `${created.length} invité(s) importé(s), import interrompu`);
    } finally {
      setBusy(false);
    }
  }

  function downloadTemplate() {
    const ev = events.filter((e) => !e.parent_id).map((e) => e.name);
    const cat = categories[0]?.label ?? '';
    const lines = [
      ['Nom', 'Prénom', 'Téléphone', 'Accompagnants', 'Catégorie', 'Étapes', 'Table'],
      ['Ngono', 'Marie', '677123456', '1', cat, ev.slice(0, 2).join(', '), tables[0]?.name ?? 'Table 1'],
      ['Kamga', 'Paul', '+237 690 11 22 33', '0', '', '', tables[0]?.name ?? 'Table 1'],
      // Une table par étape : « Dot: Table 1, Mairie: Table 5 ».
      ['Dupont', 'Claire', '+33 6 12 34 56 78', '1', '', ev.slice(0, 2).join(', '), ev.length >= 2 ? `${ev[0]}: Table 1, ${ev[1]}: Table 5` : ''],
    ];
    const csv = '﻿' + lines.map((l) => l.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele-import-invites.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  const evName = (id: string) => events.find((e) => e.id === id)?.name ?? '?';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Importer des invités">
      <div className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-borderlight px-5 py-4">
          <FileSpreadsheet className="mt-0.5 h-5 w-5 text-gold" />
          <div className="flex-1">
            <p className="font-medium text-ink">Importer une liste d'invités</p>
            <p className="text-xs text-ink-secondary">
              Fichier Excel (.xlsx) ou CSV. Première ligne : les titres des colonnes — <b>Nom</b> (obligatoire),
              Prénom, Téléphone (Cameroun ou étranger : +33…, +32…), Accompagnants (ou Places), Catégorie, Étapes (séparées par des virgules ; vide = toutes), Table (nom de la table, ou une par étape : « Dot: Table 1, Mairie: Table 5 »).
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="text-ink-secondary hover:text-ink" title="Fermer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="btn-primary">
              <UploadCloud className="h-4 w-4" /> {fileName ? 'Choisir un autre fichier' : 'Choisir le fichier'}
            </button>
            <button type="button" onClick={downloadTemplate} className="btn-outline">
              <Download className="h-4 w-4" /> Télécharger un modèle
            </button>
          </div>
          {fileName && <p className="text-xs text-ink-secondary">Fichier : {fileName}</p>}
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-paper-warm px-3 py-2 text-xs text-ink-secondary">
            <label htmlFor="import-country" className="font-medium text-ink">Numéros sans indicatif (ex. 06 12 34 56 78) :</label>
            <select
              id="import-country"
              className="input !w-auto !py-1 text-xs"
              value={defaultCountry}
              onChange={(e) => {
                const cc = e.target.value;
                setDefaultCountry(cc);
                // Fichier déjà lu : on relit les numéros avec le nouvel indicatif.
                if (table) setRows(parseGuestRows(table, events, categories, existing, cc).rows);
              }}
            >
              {DEFAULT_COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
            <span>Les numéros avec « + » ou « 00 » gardent leur propre indicatif ; 9 chiffres = Cameroun.</span>
          </div>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {rows && (
            <>
              {newTables > 0 && (
                <label className="flex items-start gap-2 rounded-xl bg-paper-warm px-3 py-2 text-xs text-ink">
                  <input type="checkbox" className="mt-0.5" checked={createTables} onChange={(e) => setCreateTables(e.target.checked)} />
                  <span>
                    Créer les {newTables} table(s) absente(s) du plan de table (« Dot: Table 1 » : créée dans la Dot ; nom seul :
                    table générale, pour toutes les étapes ; nombre de places à régler ensuite dans l'onglet « Tables »).
                    Sinon, ces invités sont importés sans ces tables.
                  </span>
                </label>
              )}
              <p className="text-sm text-ink">
                <b>{toImport.length}</b> invité(s) à importer
                {skipped > 0 && <span className="text-ink-secondary"> · {skipped} ligne(s) ignorée(s) (erreur ou déjà dans la liste)</span>}
              </p>
              <div className="overflow-x-auto rounded-xl border border-borderlight">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper-cream text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2">Ligne</th>
                      <th className="px-3 py-2">Nom</th>
                      <th className="px-3 py-2">Téléphone</th>
                      <th className="px-3 py-2">Acc.</th>
                      <th className="px-3 py-2">Catégorie</th>
                      <th className="px-3 py-2">Étapes</th>
                      <th className="px-3 py-2">Table</th>
                      <th className="px-3 py-2">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borderlight">
                    {rows.map((r) => (
                      <tr key={r.line} className={r.error || r.duplicate ? 'bg-red-50/50 text-ink-secondary' : ''}>
                        <td className="px-3 py-1.5">{r.line}</td>
                        <td className="px-3 py-1.5 font-medium text-ink">{r.name || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-1.5">{r.phone ? formatPhone(r.phone) : '—'}</td>
                        <td className="px-3 py-1.5">{r.plus_ones || ''}</td>
                        <td className="px-3 py-1.5">{categories.find((c) => c.id === r.category)?.label ?? ''}</td>
                        <td className="px-3 py-1.5">{r.invited_events.length === events.length ? 'Toutes' : r.invited_events.map(evName).join(', ') || 'Aucune'}</td>
                        <td className="px-3 py-1.5">
                          {(() => {
                            const res = seatsOf(r);
                            const label = (t: { name: string; event_id?: string | null; eventId?: string | null }) => {
                              const ev = t.event_id ?? t.eventId ?? null;
                              return `${ev ? `${evLabel(ev)} : ` : ''}${t.name}`;
                            };
                            return (
                              <>
                                {res.seats.map((t) => (
                                  <span key={t.id} className="mr-1 inline-block whitespace-nowrap">
                                    {label(t)}
                                    {t.id.startsWith('new-') && <span className="text-emerald-700"> (nouvelle)</span>}
                                  </span>
                                ))}
                                {res.missing.map((m, k) => (
                                  <span key={`m${k}`} className="mr-1 inline-block whitespace-nowrap text-amber-700" title="Table absente, non créée : l'invité sera importé sans cette table">{label(m)} ?</span>
                                ))}
                                {res.unreachable.map((m, k) => (
                                  <span key={`u${k}`} className="mr-1 inline-block whitespace-nowrap text-amber-700" title="Cette table appartient à une étape où l'invité n'est pas convié">{m.name} : pas convié(e) à son étape</span>
                                ))}
                              </>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-1.5">
                          {r.error ? (
                            <span className="text-red-700">Ignorée : {r.error}</span>
                          ) : r.duplicate ? (
                            <span className="text-amber-700">Ignorée : déjà dans la liste</span>
                          ) : r.warnings.length ? (
                            <span className="inline-flex items-start gap-1 text-amber-700"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {r.warnings.join(' ; ')}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700"><Check className="h-3 w-3" /> OK</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-borderlight px-5 py-3">
          {busy && <span className="mr-auto text-xs text-ink-secondary">Import… {progress} / {toImport.length}</span>}
          <button type="button" onClick={onClose} disabled={busy} className="btn-outline">Annuler</button>
          <button type="button" onClick={run} disabled={busy || toImport.length === 0} className="btn-primary">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Importer {toImport.length > 0 ? `${toImport.length} invité(s)` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
