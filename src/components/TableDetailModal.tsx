import { useMemo, useState } from 'react';
import { ArrowDownAZ, ArrowRightLeft, ArrowUpAZ, Armchair, CheckCircle2, Loader2, Search, Trash2, UserMinus, UserPlus, X } from 'lucide-react';
import { db } from '../lib/db';
import { formatPhone } from '../lib/phone';
import type { Guest, TableAssignment, TablePlan, WeddingEvent } from '../types/database';
import { planBulkAssign } from './GuestBulkTableModal';

/**
 * Détail d'une table (clic sur une table dans « Tables », ou sur le badge de
 * table d'un invité dans « Invités ») : liste des personnes assises, recherche,
 * tri A → Z / Z → A, sélection multiple pour les retirer de la table, les
 * transférer à une autre table ou les supprimer, et ajout d'invités.
 */

const fold = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Mode = null | 'transfer' | 'delete' | 'add';

export default function TableDetailModal({
  table,
  tables,
  assignments,
  guests,
  events,
  onChanged,
  onGuestsDeleted,
  onClose,
}: {
  table: TablePlan;
  tables: TablePlan[];
  assignments: TableAssignment[];
  guests: Guest[];
  events: WeddingEvent[];
  /** Après chaque modification : le parent recharge tables et placements. */
  onChanged: () => Promise<void> | void;
  /** Invités supprimés définitivement (le parent les retire de sa liste). */
  onGuestsDeleted?: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>(null);
  const [destId, setDestId] = useState('');
  const [addSearch, setAddSearch] = useState('');
  const [toAdd, setToAdd] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const eventName = (id: string | null) => (id ? events.find((e) => e.id === id)?.name ?? 'Étape supprimée' : 'Générale (toutes les étapes)');
  const byId = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests]);

  // Personnes assises à cette table.
  const seated = useMemo(
    () => assignments.filter((a) => a.table_id === table.id).map((a) => ({ a, g: byId.get(a.guest_id) })).filter((x): x is { a: TableAssignment; g: Guest } => !!x.g),
    [assignments, table.id, byId],
  );
  const shown = useMemo(() => {
    const q = fold(search.trim());
    const digits = search.replace(/\D/g, '');
    return seated
      .filter(({ g }) => !q || fold(g.name).includes(q) || (digits.length >= 3 && (g.phone ?? '').replace(/\D/g, '').includes(digits)))
      .sort((x, y) => x.g.name.localeCompare(y.g.name, 'fr', { sensitivity: 'base' }) * (sort === 'asc' ? 1 : -1));
  }, [seated, search, sort]);

  const present = seated.filter(({ g }) => g.checked_in_at).length;
  const over = !!(table.capacity && seated.length > table.capacity);
  const selectedGuests = seated.filter(({ g }) => selected.has(g.id));
  const allShownSelected = shown.length > 0 && shown.every(({ g }) => selected.has(g.id));

  // Invités qu'on peut ajouter : conviés à l'étape de la table, pas encore assis à une table de cette étape.
  const addable = useMemo(() => {
    const sameEvent = new Set(tables.filter((t) => (t.event_id ?? null) === (table.event_id ?? null)).map((t) => t.id));
    const seatedInEvent = new Set(assignments.filter((a) => sameEvent.has(a.table_id)).map((a) => a.guest_id));
    const q = fold(addSearch.trim());
    return guests
      .filter((g) => !table.event_id || (g.invited_events ?? []).includes(table.event_id))
      .filter((g) => !seatedInEvent.has(g.id))
      .filter((g) => !q || fold(g.name).includes(q))
      .sort((x, y) => x.name.localeCompare(y.name, 'fr', { sensitivity: 'base' }));
  }, [guests, tables, assignments, table, addSearch]);

  const dest = tables.find((t) => t.id === destId) ?? null;
  const transferPlan = useMemo(
    () => (dest ? planBulkAssign(dest, selectedGuests.map((x) => x.g), tables, assignments) : null),
    [dest, selectedGuests, tables, assignments],
  );

  function toggle(id: string, set: Set<string>, update: (s: Set<string>) => void) {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    update(next);
  }

  async function done(message: string) {
    await onChanged();
    setSelected(new Set());
    setToAdd(new Set());
    setMode(null);
    setDestId('');
    setNotice(message);
  }

  async function guard(fn: () => Promise<string>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await done(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action impossible');
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  const deleteIn = async (from: 'table_assignments' | 'guests', ids: string[]) => {
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await db.from(from).delete().in('id', ids.slice(i, i + 100));
      if (error) throw new Error(error.message);
    }
  };

  /** Retire les invités sélectionnés de cette table (ils restent dans la liste des invités). */
  const unseat = () =>
    guard(async () => {
      await deleteIn('table_assignments', selectedGuests.map((x) => x.a.id));
      return `${selectedGuests.length} invité(s) retiré(s) de « ${table.name} »`;
    });

  /** Transfert vers une autre table : quittent celle-ci (et une autre table de l'étape d'arrivée), puis sont assis à la nouvelle. */
  const transfer = () =>
    guard(async () => {
      if (!dest || !transferPlan) return '';
      const moving = [...transferPlan.toInsert, ...transferPlan.toMove.map((m) => m.guest)];
      const movingIds = new Set(moving.map((g) => g.id));
      const leave = new Set<string>([
        ...selectedGuests.filter((x) => movingIds.has(x.g.id)).map((x) => x.a.id),
        ...transferPlan.toMove.map((m) => m.from.id),
      ]);
      await deleteIn('table_assignments', [...leave]);
      const rows = moving.map((g) => ({ table_id: dest.id, guest_id: g.id }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await db.from('table_assignments').insert(rows.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
      const parts = [`${moving.length} invité(s) transféré(s) vers « ${dest.name} »`];
      if (transferPlan.notInvited.length) parts.push(`${transferPlan.notInvited.length} non convié(s) à « ${eventName(dest.event_id)} », restés ici`);
      return parts.join(' ; ');
    });

  /** Suppression définitive des invités sélectionnés. */
  const removeGuests = () =>
    guard(async () => {
      const ids = selectedGuests.map((x) => x.g.id);
      await deleteIn('guests', ids);
      onGuestsDeleted?.(ids);
      return `${ids.length} invité(s) supprimé(s)`;
    });

  /** Assied les invités cochés dans « Ajouter des invités ». */
  const add = () =>
    guard(async () => {
      const rows = [...toAdd].map((id) => ({ table_id: table.id, guest_id: id }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await db.from('table_assignments').insert(rows.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
      return `${rows.length} invité(s) ajouté(s) à « ${table.name} »`;
    });

  const otherTables = tables.filter((t) => t.id !== table.id);
  const groups = [...events.map((e) => e.id), null]
    .map((k) => ({ key: k, items: otherTables.filter((t) => (t.event_id ?? null) === k) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-6" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Table ${table.name}`}
        className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* En-tête */}
        <div className="flex items-start gap-3 border-b border-borderlight px-5 py-4">
          <Armchair className="mt-1 h-5 w-5 shrink-0 text-gold" />
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-bold text-ink">{table.name}</p>
            <p className="text-xs text-ink-secondary">
              {eventName(table.event_id)} · <span className={over ? 'font-medium text-red-600' : ''}>{seated.length}{table.capacity ? ` / ${table.capacity}` : ''} place(s){over ? ' — capacité dépassée' : ''}</span>
              {seated.length > 0 && ` · ${present} présent(s)`}
            </p>
            {table.capacity ? (
              <div className="mt-2 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-paper-warm">
                <div className={`h-full ${over ? 'bg-red-500' : 'bg-gold'}`} style={{ width: `${Math.min(100, (seated.length / table.capacity) * 100)}%` }} />
              </div>
            ) : null}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="text-ink-secondary hover:text-ink" aria-label="Fermer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Outils */}
        <div className="flex flex-wrap items-center gap-2 border-b border-borderlight px-5 py-3">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
            <input type="search" className="input !py-2 !pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher (nom, téléphone)…" aria-label="Rechercher à cette table" />
          </div>
          <div className="flex rounded-lg border border-borderlight p-0.5 text-xs">
            <button type="button" onClick={() => setSort('asc')} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium ${sort === 'asc' ? 'bg-gold text-white' : 'text-ink-secondary'}`}>
              <ArrowDownAZ className="h-3.5 w-3.5" /> A → Z
            </button>
            <button type="button" onClick={() => setSort('desc')} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-medium ${sort === 'desc' ? 'bg-gold text-white' : 'text-ink-secondary'}`}>
              <ArrowUpAZ className="h-3.5 w-3.5" /> Z → A
            </button>
          </div>
          <button type="button" onClick={() => setMode(mode === 'add' ? null : 'add')} className="btn-outline !py-1.5 text-xs">
            <UserPlus className="h-4 w-4" /> Ajouter des invités
          </button>
        </div>

        {/* Ajout d'invités */}
        {mode === 'add' && (
          <div className="space-y-2 border-b border-borderlight bg-paper-cream/50 px-5 py-3">
            <p className="text-xs text-ink-secondary">
              Invités conviés à « {eventName(table.event_id)} » et pas encore assis à une table de cette étape ({addable.length}).
            </p>
            <input type="search" className="input !py-2" value={addSearch} onChange={(e) => setAddSearch(e.target.value)} placeholder="Rechercher un invité à ajouter…" />
            <div className="max-h-40 overflow-y-auto rounded-lg border border-borderlight bg-white">
              {addable.length === 0 ? (
                <p className="px-3 py-3 text-center text-xs text-ink-secondary">Aucun invité disponible.</p>
              ) : (
                addable.map((g) => (
                  <label key={g.id} className="flex cursor-pointer items-center gap-2 border-b border-borderlight/60 px-3 py-1.5 text-sm last:border-0 hover:bg-paper-cream">
                    <input type="checkbox" checked={toAdd.has(g.id)} onChange={() => toggle(g.id, toAdd, setToAdd)} />
                    <span className="flex-1 text-ink">{g.name}</span>
                    {(g.plus_ones ?? 0) > 0 && <span className="text-xs text-ink-secondary">+{g.plus_ones}</span>}
                  </label>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setMode(null); setToAdd(new Set()); }} className="btn-outline !py-1.5 text-xs">Annuler</button>
              <button type="button" onClick={add} disabled={busy || toAdd.size === 0} className="btn-primary !py-1.5 text-xs">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Ajouter {toAdd.size || ''}
              </button>
            </div>
          </div>
        )}

        {/* Barre de sélection */}
        {selected.size > 0 && (
          <div className="space-y-2 border-b border-borderlight bg-paper-cream px-5 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-ink">{selected.size} sélectionné(s)</span>
              <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" onClick={() => setSelected(new Set())} className="btn-outline !py-1.5 text-xs">Désélectionner</button>
                <button type="button" onClick={unseat} disabled={busy} className="btn-outline !py-1.5 text-xs">
                  <UserMinus className="h-4 w-4" /> Retirer de la table
                </button>
                <button type="button" onClick={() => setMode(mode === 'transfer' ? null : 'transfer')} disabled={busy || otherTables.length === 0} className="btn-outline !py-1.5 text-xs">
                  <ArrowRightLeft className="h-4 w-4" /> Transférer vers…
                </button>
                <button type="button" onClick={() => setMode('delete')} disabled={busy} className="btn-outline !py-1.5 text-xs hover:!border-red-300 hover:!text-red-600">
                  <Trash2 className="h-4 w-4" /> Supprimer
                </button>
              </div>
            </div>

            {mode === 'transfer' && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2">
                <select className="input !w-auto !py-1.5 text-xs" value={destId} onChange={(e) => setDestId(e.target.value)} aria-label="Table d'arrivée">
                  <option value="">Choisir la table d'arrivée…</option>
                  {groups.map((g) => (
                    <optgroup key={g.key ?? 'general'} label={eventName(g.key)}>
                      {g.items.map((t) => {
                        const n = assignments.filter((a) => a.table_id === t.id).length;
                        return <option key={t.id} value={t.id}>{t.name} — {n}{t.capacity ? ` / ${t.capacity}` : ''}</option>;
                      })}
                    </optgroup>
                  ))}
                </select>
                {transferPlan && dest && (
                  <span className="text-xs text-ink-secondary">
                    {transferPlan.toInsert.length + transferPlan.toMove.length} transféré(s)
                    {transferPlan.notInvited.length > 0 && ` · ${transferPlan.notInvited.length} non convié(s) à « ${eventName(dest.event_id)} » (restent ici)`}
                    {dest.capacity && assignments.filter((a) => a.table_id === dest.id).length + transferPlan.toInsert.length + transferPlan.toMove.length > dest.capacity && (
                      <b className="text-red-600"> · capacité de « {dest.name} » dépassée</b>
                    )}
                  </span>
                )}
                <button
                  type="button"
                  onClick={transfer}
                  disabled={busy || !transferPlan || transferPlan.toInsert.length + transferPlan.toMove.length === 0}
                  className="btn-primary ml-auto !py-1.5 text-xs"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />} Transférer
                </button>
              </div>
            )}

            {mode === 'delete' && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <p>
                  Supprimer définitivement {selected.size} invité(s) de la liste des invités (pas seulement de la table), avec leurs
                  places, réponses et pointage ? Leurs liens et QR ne fonctionneront plus. Pour seulement les enlever de cette table,
                  utilisez « Retirer de la table ».
                </p>
                <div className="mt-2 flex justify-end gap-2">
                  <button type="button" onClick={() => setMode(null)} className="btn-outline !py-1 text-xs">Annuler</button>
                  <button type="button" onClick={removeGuests} disabled={busy} className="btn !py-1 bg-red-600 text-xs text-white hover:bg-red-700">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Supprimer {selected.size} invité(s)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(notice || error) && (
          <p className={`mx-5 mt-3 rounded-md px-3 py-2 text-sm ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}>{error || notice}</p>
        )}

        {/* Liste */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {seated.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-secondary">Personne n'est encore assis à cette table. Utilisez « Ajouter des invités ».</p>
          ) : shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-secondary">Aucun invité ne correspond à la recherche.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-secondary">
                <tr className="border-b border-borderlight">
                  <th className="w-8 py-2">
                    <input
                      type="checkbox"
                      aria-label="Tout sélectionner"
                      checked={allShownSelected}
                      onChange={(e) => setSelected(e.target.checked ? new Set(shown.map(({ g }) => g.id)) : new Set())}
                    />
                  </th>
                  <th className="py-2">Nom</th>
                  <th className="py-2">Téléphone</th>
                  <th className="py-2 text-center">Présence</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ g }) => (
                  <tr key={g.id} className={`border-b border-borderlight/60 last:border-0 ${selected.has(g.id) ? 'bg-paper-cream/60' : ''}`}>
                    <td className="py-2">
                      <input type="checkbox" aria-label={`Sélectionner ${g.name}`} checked={selected.has(g.id)} onChange={() => toggle(g.id, selected, setSelected)} />
                    </td>
                    <td className="py-2 font-medium text-ink">
                      {g.name}
                      {(g.plus_ones ?? 0) > 0 && <span className="ml-1 rounded-full bg-paper-cream px-1.5 text-xs font-normal text-ink-secondary">+{g.plus_ones}</span>}
                    </td>
                    <td className="py-2 text-ink-secondary">{g.phone ? formatPhone(g.phone) : '—'}</td>
                    <td className="py-2 text-center">
                      {g.checked_in_at ? (
                        <span className="badge-green"><CheckCircle2 className="h-3 w-3" /> Présent</span>
                      ) : (
                        <span className="text-xs text-ink-secondary/70">En attente</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
