import { useMemo, useState } from 'react';
import { Armchair, Check, Loader2, X } from 'lucide-react';
import { db } from '../lib/db';
import type { Guest, TableAssignment, TablePlan, WeddingEvent } from '../types/database';

/**
 * Invités → sélection → « Attribuer à une table » : place d'un coup les
 * invités cochés à une table.
 *  - seuls les invités conviés à l'étape de la table peuvent y être assis
 *    (une table « Générale », sans étape, accepte tout le monde) ;
 *  - un invité déjà assis à une autre table de la même étape y est DÉPLACÉ ;
 *  - la capacité est indiquée et un dépassement est signalé (sans bloquer).
 */

export interface BulkPlan {
  toInsert: Guest[];
  toMove: { guest: Guest; from: TableAssignment }[];
  already: Guest[];
  notInvited: Guest[];
}

/** Ce que ferait l'attribution des invités `guests` à la table `table`. */
export function planBulkAssign(table: TablePlan, guests: Guest[], tables: TablePlan[], assignments: TableAssignment[]): BulkPlan {
  const sameEventTableIds = new Set(tables.filter((t) => (t.event_id ?? null) === (table.event_id ?? null)).map((t) => t.id));
  const plan: BulkPlan = { toInsert: [], toMove: [], already: [], notInvited: [] };
  for (const g of guests) {
    if (table.event_id && !(g.invited_events ?? []).includes(table.event_id)) {
      plan.notInvited.push(g);
      continue;
    }
    const current = assignments.find((a) => a.guest_id === g.id && sameEventTableIds.has(a.table_id));
    if (current?.table_id === table.id) plan.already.push(g);
    else if (current) plan.toMove.push({ guest: g, from: current });
    else plan.toInsert.push(g);
  }
  return plan;
}

export default function GuestBulkTableModal({
  guests,
  tables,
  assignments,
  events,
  onDone,
  onClose,
}: {
  guests: Guest[];
  tables: TablePlan[];
  assignments: TableAssignment[];
  events: WeddingEvent[];
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const [tableId, setTableId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const table = tables.find((t) => t.id === tableId) ?? null;
  const plan = useMemo(() => (table ? planBulkAssign(table, guests, tables, assignments) : null), [table, guests, tables, assignments]);
  const seated = table ? assignments.filter((a) => a.table_id === table.id).length : 0;
  const after = plan ? seated + plan.toInsert.length + plan.toMove.length : 0;
  const over = !!(table?.capacity && after > table.capacity);

  const eventName = (id: string | null) => (id ? events.find((e) => e.id === id)?.name ?? 'Étape supprimée' : 'Générale (toutes les étapes)');
  // Tables groupées par étape, dans l'ordre du programme.
  const groups = useMemo(() => {
    const keys = [...events.map((e) => e.id), null] as (string | null)[];
    return keys
      .map((k) => ({ key: k, label: eventName(k), items: tables.filter((t) => (t.event_id ?? null) === k) }))
      .filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, events]);

  async function run() {
    if (!table || !plan) return;
    setBusy(true);
    setError('');
    try {
      // 1. Retirer les invités déplacés de leur ancienne table (même étape).
      const oldIds = plan.toMove.map((m) => m.from.id);
      for (let i = 0; i < oldIds.length; i += 100) {
        const { error } = await db.from('table_assignments').delete().in('id', oldIds.slice(i, i + 100));
        if (error) throw new Error(error.message);
      }
      // 2. Les asseoir à la table choisie.
      const rows = [...plan.toInsert, ...plan.toMove.map((m) => m.guest)].map((g) => ({ table_id: table.id, guest_id: g.id }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await db.from('table_assignments').insert(rows.slice(i, i + 200));
        if (error) throw new Error(error.message);
      }
      const parts = [`${rows.length} invité(s) placé(s) à « ${table.name} »`];
      if (plan.toMove.length) parts.push(`dont ${plan.toMove.length} déplacé(s) d'une autre table`);
      if (plan.notInvited.length) parts.push(`${plan.notInvited.length} non convié(s) à cette étape, ignoré(s)`);
      onDone(parts.join(' ; '));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Attribution impossible');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Attribuer à une table" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
            <Armchair className="h-5 w-5 text-gold" /> Attribuer à une table
          </h3>
          <button type="button" onClick={onClose} disabled={busy} className="text-ink-secondary hover:text-ink" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </div>
        <p className="mt-1 text-sm text-ink-secondary">{guests.length} invité(s) sélectionné(s).</p>

        {tables.length === 0 ? (
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Aucune table pour l'instant : créez-les d'abord dans l'onglet « Tables » (ou importez-les avec la colonne « Table » du fichier Excel).
          </p>
        ) : (
          <div className="mt-4">
            <label className="label" htmlFor="bulk-table">Table</label>
            <select id="bulk-table" className="input" value={tableId} onChange={(e) => setTableId(e.target.value)}>
              <option value="">Choisir une table…</option>
              {groups.map((g) => (
                <optgroup key={g.key ?? 'general'} label={g.label}>
                  {g.items.map((t) => {
                    const n = assignments.filter((a) => a.table_id === t.id).length;
                    return <option key={t.id} value={t.id}>{t.name} — {n}{t.capacity ? ` / ${t.capacity}` : ''} place(s)</option>;
                  })}
                </optgroup>
              ))}
            </select>
          </div>
        )}

        {plan && table && (
          <ul className="mt-4 space-y-1 text-sm">
            <li className="text-ink"><Check className="mr-1 inline h-4 w-4 text-emerald-600" />{plan.toInsert.length} à placer</li>
            {plan.toMove.length > 0 && <li className="text-ink">↪ {plan.toMove.length} déjà à une autre table de « {eventName(table.event_id)} » : seront déplacé(s)</li>}
            {plan.already.length > 0 && <li className="text-ink-secondary">{plan.already.length} déjà à cette table</li>}
            {plan.notInvited.length > 0 && (
              <li className="text-amber-700" title={plan.notInvited.map((g) => g.name).join(', ')}>
                {plan.notInvited.length} non convié(s) à « {eventName(table.event_id)} » : ignoré(s)
              </li>
            )}
            <li className={over ? 'font-medium text-red-600' : 'text-ink-secondary'}>
              Après : {after}{table.capacity ? ` / ${table.capacity}` : ''} place(s){over ? ' — capacité dépassée' : ''}
            </li>
          </ul>
        )}
        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="btn-outline">Annuler</button>
          <button
            type="button"
            onClick={run}
            disabled={busy || !plan || plan.toInsert.length + plan.toMove.length === 0}
            className="btn-primary"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Armchair className="h-4 w-4" />}
            Placer {plan ? plan.toInsert.length + plan.toMove.length : ''} invité(s)
          </button>
        </div>
      </div>
    </div>
  );
}
