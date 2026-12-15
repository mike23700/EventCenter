import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import SuccessModal from '../../../components/SuccessModal';
import BulkWhatsAppSender, { readSent } from './BulkWhatsAppSender';
import BulkPassSender, { readPassSent } from './BulkPassSender';
import { useOutletContext } from 'react-router-dom';
import { Plus, Pencil, Trash2, Check, X, Users, Filter, ClipboardList, QrCode, Link2, MessageCircle, Download, FileSpreadsheet, Armchair, ArrowDownAZ, ArrowDownUp, ArrowUpAZ, Search, Ticket } from 'lucide-react';
import { db } from '../../../lib/db';
import type { Wedding, WeddingEvent, Guest, Section, GuestResponse, Json, TablePlan, TableAssignment } from '../../../types/database';
import { formatDate, formatDateTime } from '../../../lib/format';
import { generateGuestQrDataUrl } from '../../../lib/guestQr';
import { buildInviteMessage, coupleLabel, guestRef, invitationTheme, personalInviteUrl, whatsappLink } from '../../../lib/invitation';
import GuestImportModal from '../../../components/GuestImportModal';
import { AdminPageSkeleton } from '../../../components/Skeleton';
import { cleanPhoneInput, formatPhone, normalizePhone, PHONE_HINT, phoneError } from '../../../lib/phone';
import GuestBulkTableModal from '../../../components/GuestBulkTableModal';
import TableDetailModal from '../../../components/TableDetailModal';

/** Copier le lien personnel / l'envoyer par WhatsApp. */
function GuestInviteActions({ wedding, guest }: { wedding: Wedding; guest: Guest }) {
  const [copied, setCopied] = useState(false);
  const link = personalInviteUrl(wedding.slug, guest);
  const message = buildInviteMessage(invitationTheme(wedding.theme).inviteMessage, {
    nom: guest.name,
    couple: coupleLabel(wedding),
    lien: link,
  }, wedding.event_type);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      window.prompt('Copiez le lien :', link);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <>
      <button onClick={copy} className="btn-outline !px-2" title={copied ? 'Lien copié !' : 'Copier le lien personnel'}>
        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Link2 className="h-4 w-4" />}
      </button>
      <a
        href={whatsappLink(guest.phone, message)}
        target="_blank"
        rel="noreferrer"
        className="btn-outline !px-2"
        title={guest.phone ? 'Envoyer l\'invitation sur WhatsApp' : 'Envoyer sur WhatsApp (choisir le contact)'}
      >
        <MessageCircle className="h-4 w-4 text-emerald-600" />
      </a>
    </>
  );
}

function csvCell(v: string): string {
  return /[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Bouton de téléchargement du QR d'invitation d'un invité (pour impression/envoi). */
function GuestQrDownload({ wedding, guest }: { wedding: Wedding; guest: Guest }) {
  const [dataUrl, setDataUrl] = useState('');
  const [loading, setLoading] = useState(false);

  async function download() {
    setLoading(true);
    const url = dataUrl || (await generateGuestQrDataUrl(wedding.id, guest.qr_token));
    if (!dataUrl) setDataUrl(url);
    setLoading(false);
    // Déclenche le téléchargement immédiatement (au lieu d'attendre un
    // second clic sur un <a> qui n'apparaîtrait qu'après génération).
    const a = document.createElement('a');
    a.href = url;
    a.download = `invitation-${guest.name.trim().toLowerCase().replace(/\s+/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <button onClick={download} disabled={loading} className="btn-outline !px-2" title="Télécharger le QR">
      <QrCode className="h-4 w-4" />
    </button>
  );
}

interface Draft {
  id?: string;
  name: string;
  phone: string;
  plus_ones: number;
  category: string;
  invited_events: string[];
}

const empty: Draft = { name: '', phone: '', plus_ones: 0, category: '', invited_events: [] };

interface GuestCategory {
  id: string;
  label: string;
  quota: number | null;
}

/** Catégories de réservation définies dans la section RSVP (Famille, Amis…). */
function parseCategories(sections: Section[]): GuestCategory[] {
  const rsvp = sections.find((s) => s.type === 'rsvp');
  const c = rsvp?.content && typeof rsvp.content === 'object' && !Array.isArray(rsvp.content) ? (rsvp.content as Record<string, unknown>) : {};
  return Array.isArray(c.categories)
    ? (c.categories as Record<string, unknown>[])
        .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && String(x.label).trim())
        .map((x) => ({ id: String(x.id), label: String(x.label), quota: typeof x.quota === 'number' ? x.quota : null }))
    : [];
}

interface QuestionMeta {
  key: string;
  label: string;
  type: 'single' | 'multiple' | 'open';
  options: string[];
  sectionTitle: string;
}

/** Extrait les questions des blocs "questionnaire" des parties mixtes du mariage. */
function parseQuestionsFromSections(sections: Section[]): QuestionMeta[] {
  const out: QuestionMeta[] = [];
  for (const section of sections) {
    const record = section.content && typeof section.content === 'object' && !Array.isArray(section.content)
      ? (section.content as Record<string, unknown>)
      : {};
    const blocks = record['blocks'];
    if (!Array.isArray(blocks)) continue;
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      const block = b as Record<string, unknown>;
      if (block.type !== 'questionnaire' || !Array.isArray(block.questions)) continue;
      for (const q of block.questions) {
        if (!q || typeof q !== 'object') continue;
        const question = q as Record<string, unknown>;
        if (typeof question.id !== 'string' || typeof question.label !== 'string' || !question.label) continue;
        out.push({
          key: `${section.id}:${block.id}:${question.id}`,
          label: question.label,
          type: (question.type as QuestionMeta['type']) ?? 'open',
          options: Array.isArray(question.options) ? question.options.filter((o): o is string => typeof o === 'string' && o !== '') : [],
          sectionTitle: (block.title as string) || section.title || 'Partie mixte',
        });
      }
    }
  }
  return out;
}

function answerMatches(answer: Json | undefined, wanted: string): boolean {
  if (Array.isArray(answer)) return answer.includes(wanted);
  if (typeof answer === 'string') return answer === wanted;
  return false;
}

function answerContains(answer: Json | undefined, needle: string): boolean {
  const text = Array.isArray(answer)
    ? answer.filter((v) => typeof v === 'string').join(' ')
    : typeof answer === 'string' ? answer : '';
  return text.toLowerCase().includes(needle.toLowerCase());
}

/** Texte comparable : sans accents ni majuscules (« Émilie » → « emilie »). */
function foldText(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Gestion des invités : ajout manuel, téléphone, étapes conviées. */
export default function GuestsEditor() {
  const { wedding } = useOutletContext<{ wedding: Wedding }>();
  const [guests, setGuests] = useState<Guest[]>([]);
  const [events, setEvents] = useState<WeddingEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [eventFilter, setEventFilter] = useState<string>('');
  const [responseCounts, setResponseCounts] = useState<Record<string, number>>({});
  const [questions, setQuestions] = useState<QuestionMeta[]>([]);
  const [responses, setResponses] = useState<GuestResponse[]>([]);
  const [questionFilter, setQuestionFilter] = useState('');
  const [answerFilter, setAnswerFilter] = useState('');
  const [viewingResponsesFor, setViewingResponsesFor] = useState<string | null>(null);
  const [categories, setCategories] = useState<GuestCategory[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  // Invité en attente de confirmation de suppression (fenêtre de confirmation).
  const [confirmingDelete, setConfirmingDelete] = useState<Guest | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Sélection multiple → envoi groupé guidé sur WhatsApp.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  // Envoi groupé des pass (QR d'entrée) sur WhatsApp.
  const [passOpen, setPassOpen] = useState(false);
  const [passSent, setPassSent] = useState<Record<string, string>>(() => readPassSent(wedding.id));
  // Date affichée sur le pass, comme sur le site (date de la couverture, sinon 1re étape datée).
  const [dateLabel, setDateLabel] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  // Plan de table (colonne « Table », attribution groupée, import Excel).
  const [tables, setTables] = useState<TablePlan[]>([]);
  const [assignments, setAssignments] = useState<TableAssignment[]>([]);
  // Recherche et tri de la liste.
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'' | 'asc' | 'desc'>('');
  // Actions groupées sur la sélection.
  const [bulkTableOpen, setBulkTableOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  // Table ouverte en détail (clic sur le badge de table d'un invité).
  const [openTableId, setOpenTableId] = useState<string | null>(null);
  const [waSent, setWaSent] = useState<Record<string, string>>(() => readSent(wedding.id));
  const [success, setSuccess] = useState('');
  const closeSuccess = useCallback(() => setSuccess(''), []);

  useEffect(() => {
    if (!wedding) return;
    let active = true;
    (async () => {
      const [{ data: g }, { data: evs }, { data: secs }] = await Promise.all([
        db.from<Guest>('guests').select('*').eq('wedding_id', wedding.id).order('created_at'),
        db.from('wedding_events').select('*').eq('wedding_id', wedding.id).order('position'),
        db.from('sections').select('*').eq('wedding_id', wedding.id),
      ]);
      if (!active) return;
      setGuests(g ?? []);
      setEvents(evs ?? []);
      reloadTables();
      setQuestions(parseQuestionsFromSections((secs ?? []).filter((x: Section) => x.type === 'mixed')));
      setCategories(parseCategories(secs ?? []));
      const cover = (secs ?? []).find((x: Section) => x.type === 'cover')?.content as Record<string, unknown> | undefined;
      const firstDated = (evs ?? []).find((e: WeddingEvent) => e.date);
      setDateLabel(typeof cover?.['date'] === 'string' && cover['date'] ? (cover['date'] as string) : firstDated?.date ? formatDate(firstDated.date) : '');
      setLoading(false);

      const guestIds = (g ?? []).map((row) => row.id);
      if (guestIds.length > 0) {
        // Par paquets de 100 : une liste de centaines d'identifiants dans l'adresse dépasserait la limite du serveur.
        const resp: GuestResponse[] = [];
        for (let i = 0; i < guestIds.length; i += 100) {
          const { data } = await db.from('guest_responses').select('*').in('guest_id', guestIds.slice(i, i + 100));
          resp.push(...((data ?? []) as GuestResponse[]));
        }
        if (!active) return;
        setResponses(resp);
        const counts: Record<string, number> = {};
        for (const r of resp) counts[r.guest_id] = (counts[r.guest_id] ?? 0) + 1;
        setResponseCounts(counts);
      }
    })();
    return () => {
      active = false;
    };
  }, [wedding]);

  // Pointage à l'entrée : se fait souvent depuis un autre appareil (scanner),
  // donc on ré-interroge périodiquement `checked_in_at` pour que la colonne
  // « Présence » se mette à jour sans que la page ait besoin d'être rechargée.
  useEffect(() => {
    if (!wedding) return;
    let active = true;
    const interval = setInterval(async () => {
      const { data } = await db
        .from<Pick<Guest, 'id' | 'checked_in_at'>>('guests')
        .select('id, checked_in_at')
        .eq('wedding_id', wedding.id);
      if (!active || !data) return;
      const checkedInById = new Map(data.map((row) => [row.id, row.checked_in_at]));
      setGuests((prev) =>
        prev.map((g) =>
          checkedInById.has(g.id) && checkedInById.get(g.id) !== g.checked_in_at
            ? { ...g, checked_in_at: checkedInById.get(g.id) ?? null }
            : g,
        ),
      );
    }, 4000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [wedding]);

  const answersByGuestAndQuestion = useMemo(() => {
    const map = new Map<string, Json>();
    for (const r of responses) map.set(`${r.guest_id}::${r.question_key}`, r.answer);
    return map;
  }, [responses]);

  function formatAnswer(a: Json | undefined): string {
    if (Array.isArray(a)) {
      const parts = a.filter((v): v is string => typeof v === 'string' && v !== '');
      return parts.length > 0 ? parts.join(', ') : '—';
    }
    if (typeof a === 'string') return a || '—';
    return '—';
  }

  function guestAnswers(guestId: string): { question: QuestionMeta; answer: Json | undefined }[] {
    return questions
      .map((q) => ({ question: q, answer: answersByGuestAndQuestion.get(`${guestId}::${q.key}`) }))
      .filter((entry) => entry.answer !== undefined);
  }

  const selectedQuestion = useMemo(
    () => questions.find((q) => q.key === questionFilter) ?? null,
    [questions, questionFilter],
  );

  const answerOptions = useMemo(() => {
    if (!selectedQuestion) return [];
    const seen = new Set(selectedQuestion.options);
    for (const r of responses) {
      if (r.question_key !== selectedQuestion.key) continue;
      const a = r.answer;
      if (Array.isArray(a)) a.forEach((v) => typeof v === 'string' && v && seen.add(v));
      else if (typeof a === 'string' && a) seen.add(a);
    }
    return Array.from(seen);
  }, [selectedQuestion, responses]);

  const countsByEvent = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ev of events) counts[ev.id] = 0;
    for (const g of guests) {
      for (const evId of g.invited_events ?? []) {
        if (evId in counts) counts[evId] += 1;
      }
    }
    return counts;
  }, [events, guests]);

  // Tables de chaque invité (une par étape au plus).
  const tablesByGuest = useMemo(() => {
    const byId = new Map(tables.map((t) => [t.id, t]));
    const m = new Map<string, TablePlan[]>();
    for (const a of assignments) {
      const t = byId.get(a.table_id);
      if (!t) continue;
      m.set(a.guest_id, [...(m.get(a.guest_id) ?? []), t]);
    }
    return m;
  }, [tables, assignments]);

  const filteredGuests = useMemo(() => {
    let list = eventFilter ? guests.filter((g) => (g.invited_events ?? []).includes(eventFilter)) : guests;
    if (categoryFilter) list = list.filter((g) => (categoryFilter === '__none' ? !g.category : g.category === categoryFilter));
    if (selectedQuestion) {
      list = list.filter((g) => {
        const answer = answersByGuestAndQuestion.get(`${g.id}::${selectedQuestion.key}`);
        if (!answerFilter) return answer !== undefined;
        return selectedQuestion.type === 'open' ? answerContains(answer, answerFilter) : answerMatches(answer, answerFilter);
      });
    }
    // Recherche : nom (sans tenir compte des accents ni des majuscules), téléphone ou nom de table.
    const q = foldText(search.trim());
    if (q) {
      const qDigits = search.replace(/\D/g, '');
      list = list.filter((g) =>
        foldText(g.name).includes(q) ||
        (qDigits.length >= 3 && (g.phone ?? '').replace(/\D/g, '').includes(qDigits)) ||
        (tablesByGuest.get(g.id) ?? []).some((t) => foldText(t.name).includes(q)),
      );
    }
    if (sort) {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) * (sort === 'asc' ? 1 : -1));
    }
    return list;
  }, [guests, eventFilter, categoryFilter, selectedQuestion, answerFilter, answersByGuestAndQuestion, search, sort, tablesByGuest]);

  // Places (1 + accompagnants) par catégorie, pour l'affichage des quotas.
  const placesByCategory = useMemo(() => {
    const m: Record<string, number> = {};
    for (const g of guests) {
      const k = g.category || '__none';
      m[k] = (m[k] ?? 0) + 1 + Math.max(0, g.plus_ones ?? 0);
    }
    return m;
  }, [guests]);

  if (loading) return <AdminPageSkeleton />;
  if (error) return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>;

  function eventName(id: string): string {
    const ev = events.find((e) => e.id === id);
    if (!ev) return '?';
    return ev.parent_id ? `↳ ${ev.name}` : ev.name;
  }

  function openCreate() {
    setDraft({ ...empty, invited_events: events.map((e) => e.id) });
  }
  function openEdit(g: Guest) {
    setDraft({
      id: g.id,
      name: g.name,
      phone: g.phone ?? '',
      plus_ones: g.plus_ones ?? 0,
      category: g.category ?? '',
      invited_events: g.invited_events ?? [],
    });
  }

  function toggleInvited(id: string) {
    if (!draft) return;
    const list = draft.invited_events.includes(id)
      ? draft.invited_events.filter((e) => e !== id)
      : [...draft.invited_events, id];
    setDraft({ ...draft, invited_events: list });
  }

  async function saveDraft() {
    if (!draft || !draft.name.trim()) return;
    const normalized = normalizePhone(draft.phone);
    if (normalized.error !== null) {
      setError(normalized.error);
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      name: draft.name.trim(),
      phone: normalized.phone || null,
      plus_ones: Math.max(0, Math.min(20, Math.floor(draft.plus_ones || 0))),
      category: draft.category || null,
      invited_events: draft.invited_events,
    };
    if (draft.id) {
      const { error } = await db.from('guests').update(payload).eq('id', draft.id);
      if (error) setError(error.message);
      else {
        setGuests((prev) => prev.map((g) => (g.id === draft.id ? { ...g, ...payload } : g)));
        setSuccess('Invité enregistré');
      }
    } else {
      const { data, error } = await db
        .from('guests')
        .insert({ wedding_id: wedding.id, ...payload })
        .select('*')
        .single();
      if (error) setError(error.message);
      else {
        setGuests((prev) => [...prev, data]);
        setSuccess('Invité ajouté');
      }
    }
    setSaving(false);
    setDraft(null);
  }

  function exportLinks() {
    const couple = coupleLabel(wedding);
    const tpl = invitationTheme(wedding.theme).inviteMessage;
    const rows = [['Nom', 'Téléphone', 'Places', 'Catégorie', 'Référence', 'Lien personnel', 'Message']];
    for (const g of filteredGuests) {
      const link = personalInviteUrl(wedding.slug, g);
      rows.push([
        g.name,
        g.phone ?? '',
        String(1 + (g.plus_ones ?? 0)),
        categories.find((c) => c.id === g.category)?.label ?? '',
        guestRef(g.qr_token),
        link,
        buildInviteMessage(tpl, { nom: g.name, couple, lien: link }, wedding.event_type),
      ]);
    }
    // BOM UTF-8 + « ; » : s'ouvre correctement dans Excel en français.
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `liens-invitations-${wedding.slug}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /** Tables de l'événement et invités placés (colonne « Table », attribution groupée). */
  async function reloadTables() {
    const { data: t } = await db.from<TablePlan>('tables_plan').select('*').eq('wedding_id', wedding.id).order('position');
    const list = (t ?? []) as TablePlan[];
    setTables(list);
    const all: TableAssignment[] = [];
    for (let i = 0; i < list.length; i += 100) {
      const { data } = await db.from<TableAssignment>('table_assignments').select('*').in('table_id', list.slice(i, i + 100).map((x) => x.id));
      all.push(...((data ?? []) as TableAssignment[]));
    }
    setAssignments(all);
  }

  /** Suppression groupée des invités sélectionnés (par paquets de 100). */
  async function removeSelected() {
    const ids = [...selected];
    setDeleting(true);
    let done = 0;
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const { error } = await db.from('guests').delete().in('id', chunk);
        if (error) throw new Error(error.message);
        done += chunk.length;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Suppression impossible');
    } finally {
      const gone = new Set(ids.slice(0, done));
      setGuests((prev) => prev.filter((g) => !gone.has(g.id)));
      setAssignments((prev) => prev.filter((a) => !gone.has(a.guest_id)));
      setSelected(new Set());
      setDeleting(false);
      setBulkDeleteOpen(false);
      if (done) setSuccess(`${done} invité(s) supprimé(s)`);
    }
  }

  async function remove(id: string) {
    setDeleting(true);
    const { error } = await db.from('guests').delete().eq('id', id);
    setDeleting(false);
    setConfirmingDelete(null);
    if (error) setError(error.message);
    else {
      setGuests((prev) => prev.filter((g) => g.id !== id));
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl">
          <h2 className="font-display text-xl font-bold text-ink">
            Invités
            {guests.length > 0 && (
              <span className="ml-2 rounded-full bg-paper-cream px-2 py-0.5 align-middle font-sans text-xs font-medium text-ink-secondary">
                {guests.length}
              </span>
            )}
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Ajoutez vos invités et indiquez à quelles étapes ils sont conviés — ou laissez-les s'inscrire eux-mêmes
            depuis le site. Chacun reçoit un QR d'invitation, à scanner (onglet « Entrée ») le jour J.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
          {/* Fichiers : importer / exporter, regroupés */}
          <div className="inline-flex overflow-hidden rounded-lg border border-borderlight bg-white">
            <button
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-ink transition hover:bg-paper-cream"
              title="Importer une liste d'invités depuis un fichier Excel (.xlsx) ou CSV"
            >
              <FileSpreadsheet className="h-4 w-4 text-gold" />
              Importer
            </button>
            {guests.length > 0 && (
              <button
                onClick={exportLinks}
                className="inline-flex items-center gap-1.5 border-l border-borderlight px-3 py-2 text-sm font-medium text-ink transition hover:bg-paper-cream"
                title="Liens personnels de tous les invités affichés (CSV / Excel)"
              >
                <Download className="h-4 w-4 text-gold" />
                Exporter les liens
              </button>
            )}
          </div>
          <button onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" />
            Ajouter un invité
          </button>
        </div>
      </div>

      {importOpen && (
        <GuestImportModal
          weddingId={wedding.id}
          events={events}
          categories={categories}
          existing={guests}
          tables={tables}
          onClose={() => setImportOpen(false)}
          onImported={(created, summary) => {
            setGuests((prev) => [...prev, ...created]);
            setImportOpen(false);
            reloadTables();
            setSuccess(summary);
          }}
        />
      )}

      {events.length === 0 && (
        <div className="card text-sm text-ink-secondary">
          Ajoutez d'abord des sous-évènements (dot, mairie, église, soirée…) dans l'onglet
          « Programme » pour pouvoir convié vos invités à des étapes précises.
        </div>
      )}

      {categories.length > 0 && !draft && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-ink-secondary">
            <Users className="h-3.5 w-3.5" /> Catégorie
          </span>
          {[{ id: '', label: 'Toutes', quota: null as number | null }, ...categories, { id: '__none', label: 'Sans catégorie', quota: null }].map((c) => (
            <button
              key={c.id || 'all'}
              onClick={() => setCategoryFilter(c.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                categoryFilter === c.id ? 'bg-gold text-white' : 'border border-borderlight bg-paper-warm text-ink-secondary'
              }`}
            >
              {c.label}
              {c.id && ` · ${placesByCategory[c.id] ?? 0}${c.quota ? `/${c.quota}` : ''} pl.`}
            </button>
          ))}
        </div>
      )}

      {events.length > 0 && !draft && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-ink-secondary">
            <Filter className="h-3.5 w-3.5" /> Filtrer par partie
          </span>
          <button
            onClick={() => setEventFilter('')}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              eventFilter === '' ? 'bg-gold text-white' : 'border border-borderlight bg-paper-warm text-ink-secondary'
            }`}
          >
            Toutes ({guests.length})
          </button>
          {events.map((ev) => (
            <button
              key={ev.id}
              onClick={() => setEventFilter(ev.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                eventFilter === ev.id ? 'bg-gold text-white' : 'border border-borderlight bg-paper-warm text-ink-secondary'
              }`}
            >
              {eventName(ev.id)} ({countsByEvent[ev.id] ?? 0})
            </button>
          ))}
        </div>
      )}

      {questions.length > 0 && !draft && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-ink-secondary">
            <ClipboardList className="h-3.5 w-3.5" /> Filtrer par réponse
          </span>
          <select
            className="input w-auto"
            value={questionFilter}
            onChange={(e) => {
              setQuestionFilter(e.target.value);
              setAnswerFilter('');
            }}
          >
            <option value="">Toutes les questions</option>
            {questions.map((q) => (
              <option key={q.key} value={q.key}>
                {q.sectionTitle} — {q.label}
              </option>
            ))}
          </select>
          {selectedQuestion && (
            selectedQuestion.type === 'open' ? (
              <input
                className="input w-auto"
                placeholder="Contient…"
                value={answerFilter}
                onChange={(e) => setAnswerFilter(e.target.value)}
              />
            ) : (
              <select className="input w-auto" value={answerFilter} onChange={(e) => setAnswerFilter(e.target.value)}>
                <option value="">A répondu (peu importe quoi)</option>
                {answerOptions.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            )
          )}
          {selectedQuestion && (
            <button onClick={() => { setQuestionFilter(''); setAnswerFilter(''); }} className="btn-outline !px-2" title="Effacer le filtre">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {!draft && filteredGuests.length === 0 && (
        <div className="card text-center text-ink-secondary">Aucun invité pour le moment.</div>
      )}

      {draft && (
        <div className="card space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Nom *</label>
              <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Marie Dupont" />
            </div>
            <div>
              <label className="label">Téléphone</label>
              <input
                className="input"
                inputMode="tel"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: cleanPhoneInput(e.target.value) })}
                placeholder="679… ou +33 6 12 34 56 78"
              />
              <p className={`mt-1 text-[11px] ${phoneError(draft.phone) ? 'text-red-600' : 'text-ink-secondary'}`}>{phoneError(draft.phone) ?? PHONE_HINT}</p>
            </div>
            <div>
              <label className="label">Accompagnant(s)</label>
              <input
                type="number"
                min={0}
                max={20}
                className="input"
                value={draft.plus_ones}
                onChange={(e) => setDraft({ ...draft, plus_ones: Number(e.target.value) || 0 })}
              />
              <p className="mt-1 text-xs text-ink-secondary">
                Le pass affichera {1 + (draft.plus_ones || 0)} personne{draft.plus_ones > 0 ? 's' : ''}.
              </p>
            </div>
            {categories.length > 0 && (
              <div>
                <label className="label">Catégorie</label>
                <select className="input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                  <option value="">— Aucune —</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}{c.quota ? ` (${placesByCategory[c.id] ?? 0}/${c.quota} places)` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {events.length > 0 && (
            <div>
              <label className="label">Convié aux étapes</label>
              <div className="flex flex-wrap gap-2">
                {events.map((ev) => (
                  <button
                    key={ev.id}
                    onClick={() => toggleInvited(ev.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      draft.invited_events.includes(ev.id)
                        ? 'bg-gold text-white'
                        : 'border border-borderlight bg-paper-warm text-ink-secondary'
                    }`}
                    title={ev.date ? formatDateTime(ev.date) : ''}
                  >
                    {eventName(ev.id)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setDraft(null)} className="btn-outline">
              <X className="h-4 w-4" /> Annuler
            </button>
            <button
              onClick={saveDraft}
              disabled={saving || !draft.name.trim() || phoneError(draft.phone) !== null}
              className="btn-primary"
            >
              <Check className="h-4 w-4" /> {saving ? '…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      )}

      {guests.length > 0 && !draft && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
            <input
              type="search"
              className="input !pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un invité (nom, téléphone, table)…"
              aria-label="Rechercher un invité"
            />
          </div>
          <div className="flex rounded-lg border border-borderlight bg-white p-0.5 text-xs">
            {([['', 'Ordre d’ajout'], ['asc', 'A → Z'], ['desc', 'Z → A']] as const).map(([id, label]) => (
              <button
                key={id || 'none'}
                type="button"
                onClick={() => setSort(id)}
                className={`rounded-md px-3 py-1.5 font-medium transition ${sort === id ? 'bg-gold text-white' : 'text-ink-secondary hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {(search || filteredGuests.length !== guests.length) && (
            <span className="text-xs text-ink-secondary">{filteredGuests.length} / {guests.length} invité(s)</span>
          )}
        </div>
      )}

      {guests.length > 0 && filteredGuests.length === 0 && !draft && (
        <p className="rounded-xl border border-dashed border-borderlight bg-white px-4 py-6 text-center text-sm text-ink-secondary">
          Aucun invité ne correspond à la recherche ou aux filtres.
        </p>
      )}

      {filteredGuests.length > 0 && !draft && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-borderlight bg-white px-3 py-2 text-sm">
          <span className="text-ink-secondary">
            {selected.size > 0 ? `${selected.size} invité${selected.size > 1 ? 's' : ''} sélectionné${selected.size > 1 ? 's' : ''}` : 'Cochez des invités pour les placer à une table, les supprimer, ou leur envoyer leur invitation ou leur pass sur WhatsApp.'}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-outline !py-1.5 text-xs"
              onClick={() => setSelected(new Set(filteredGuests.filter((g) => !waSent[g.id]).map((g) => g.id)))}
              title="Sélectionner les invités affichés qui n'ont pas encore reçu leur invitation"
            >
              Pas encore envoyés
            </button>
            {selected.size > 0 && (
              <>
                <button type="button" className="btn-outline !py-1.5 text-xs" onClick={() => setSelected(new Set())}>Désélectionner</button>
                <button type="button" className="btn-outline !py-1.5 text-xs" onClick={() => setBulkTableOpen(true)}>
                  <Armchair className="h-4 w-4" /> Attribuer à une table
                </button>
                <button type="button" className="btn-outline !py-1.5 text-xs hover:!border-red-300 hover:!text-red-600" onClick={() => setBulkDeleteOpen(true)}>
                  <Trash2 className="h-4 w-4" /> Supprimer ({selected.size})
                </button>
                <button type="button" className="btn-outline !py-1.5 text-xs" onClick={() => setPassOpen(true)} title="Envoyer à chacun son pass (QR d'entrée) sur WhatsApp, avec un message personnalisé">
                  <Ticket className="h-4 w-4" /> Envoyer les pass ({selected.size})
                </button>
                <button type="button" className="btn !py-1.5 bg-emerald-600 text-xs text-white hover:bg-emerald-700" onClick={() => setBulkOpen(true)}>
                  <MessageCircle className="h-4 w-4" /> Envoyer sur WhatsApp ({selected.size})
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {filteredGuests.length > 0 && !draft && (
        <div className="overflow-x-auto rounded-2xl border border-borderlight bg-white shadow-sm">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-borderlight bg-paper-cream text-xs uppercase tracking-wide text-ink-secondary">
              <tr>
                <th className="w-10 py-3 pl-4">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner"
                    checked={filteredGuests.length > 0 && filteredGuests.every((g) => selected.has(g.id))}
                    onChange={(e) => setSelected(e.target.checked ? new Set(filteredGuests.map((g) => g.id)) : new Set())}
                  />
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setSort(sort === 'asc' ? 'desc' : sort === 'desc' ? '' : 'asc')}
                    className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-ink"
                    title="Trier par nom (A → Z, Z → A, ordre d'ajout)"
                  >
                    Nom {sort === 'asc' ? <ArrowDownAZ className="h-3.5 w-3.5" /> : sort === 'desc' ? <ArrowUpAZ className="h-3.5 w-3.5" /> : <ArrowDownUp className="h-3.5 w-3.5 opacity-50" />}
                  </button>
                </th>
                <th className="px-4 py-3">Téléphone</th>
                <th className="px-4 py-3">Convié à</th>
                <th className="px-4 py-3">Table</th>
                <th className="px-4 py-3 text-center" title="Réponses aux questions personnalisées ajoutées dans une partie mixte du site (allergies, chanson, etc.)">
                  Réponses
                </th>
                <th className="px-4 py-3 text-center">Présence</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredGuests.map((g) => (
                <Fragment key={g.id}>
                  <tr className={`border-b border-borderlight/60 last:border-0 ${selected.has(g.id) ? 'bg-paper-cream/50' : ''}`}>
                    <td className="py-3 pl-4">
                      <input
                        type="checkbox"
                        aria-label={`Sélectionner ${g.name}`}
                        checked={selected.has(g.id)}
                        onChange={() => setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.id)) next.delete(g.id);
                          else next.add(g.id);
                          return next;
                        })}
                      />
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">{g.name}{waSent[g.id] && <span className="ml-1 rounded-full bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-700" title={`Invitation envoyée sur WhatsApp le ${new Date(waSent[g.id]).toLocaleString('fr-FR')} (depuis cet appareil)`}>WhatsApp ✓</span>}{passSent[g.id] && <span className="ml-1 rounded-full bg-sky-50 px-1.5 text-[10px] font-medium text-sky-700" title={`Pass envoyé sur WhatsApp le ${new Date(passSent[g.id]).toLocaleString('fr-FR')} (depuis cet appareil)`}>Pass ✓</span>}{(g.plus_ones ?? 0) > 0 && <span className="ml-1 rounded-full bg-paper-cream px-1.5 text-xs text-ink-secondary" title="Accompagnants">+{g.plus_ones}</span>}{g.category && categories.find((c) => c.id === g.category) && <span className="ml-1 rounded-full border border-gold/40 px-1.5 text-[10px] text-gold">{categories.find((c) => c.id === g.category)!.label}</span>}</td>
                    <td className="px-4 py-3 text-ink-secondary">{g.phone ? formatPhone(g.phone) : '—'}</td>
                    <td className="px-4 py-3">
                      {(g.invited_events ?? []).length === 0 ? (
                        <span className="text-xs text-ink-secondary/70">Toutes ?</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {(g.invited_events ?? []).map((id) => (
                            <span key={id} className="badge badge-slate">{eventName(id)}</span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">
                      {(tablesByGuest.get(g.id) ?? []).length === 0 ? (
                        <span className="text-xs text-ink-secondary/70">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {(tablesByGuest.get(g.id) ?? []).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setOpenTableId(t.id)}
                              className="badge badge-slate hover:opacity-75"
                              title={`${t.event_id ? eventName(t.event_id) : 'Table générale'} — voir la liste de cette table`}
                            >
                              {t.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-ink-secondary">
                      {responseCounts[g.id] ? (
                        <button
                          onClick={() => setViewingResponsesFor(viewingResponsesFor === g.id ? null : g.id)}
                          className="badge badge-slate hover:opacity-75"
                          title="Voir les réponses de cet invité"
                        >
                          {responseCounts[g.id]}
                        </button>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {g.checked_in_at ? (
                        <span className="badge-green" title={new Date(g.checked_in_at).toLocaleString('fr-FR')}>Présent</span>
                      ) : (
                        <span className="text-xs text-ink-secondary/70">En attente</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <GuestInviteActions wedding={wedding} guest={g} />
                        <GuestQrDownload wedding={wedding} guest={g} />
                        <button onClick={() => openEdit(g)} className="btn-outline !px-2" title="Modifier"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => setConfirmingDelete(g)} className="btn-outline !px-2 hover:!border-red-300 hover:!text-red-600" title="Supprimer"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                  {viewingResponsesFor === g.id && (
                    <tr className="border-b border-borderlight/60 bg-paper-cream/60 last:border-0">
                      <td colSpan={8} className="px-4 py-3">
                        <div className="space-y-2">
                          {guestAnswers(g.id).map(({ question, answer }) => (
                            <div key={question.key} className="text-sm">
                              <p className="text-xs font-medium uppercase tracking-wide text-ink-secondary">
                                {question.sectionTitle} — {question.label}
                              </p>
                              <p className="text-ink">{formatAnswer(answer)}</p>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-sm text-ink-secondary">
        <Users className="mr-1 inline h-4 w-4" />
        {filteredGuests.length} invité{filteredGuests.length > 1 ? 's' : ''}
        {eventFilter || selectedQuestion ? ' correspondant' + (filteredGuests.length > 1 ? 's' : '') : ' enregistré' + (filteredGuests.length > 1 ? 's' : '')}
        {eventFilter || selectedQuestion ? ` (sur ${guests.length} au total).` : '.'}
      </p>

      {passOpen && (
        <BulkPassSender
          wedding={wedding}
          guests={guests.filter((g) => selected.has(g.id))}
          tables={tables}
          assignments={assignments}
          dateLabel={dateLabel}
          onClose={() => setPassOpen(false)}
          onSentChange={setPassSent}
        />
      )}

      {bulkOpen && (
        <BulkWhatsAppSender
          wedding={wedding}
          guests={guests.filter((g) => selected.has(g.id))}
          onClose={() => setBulkOpen(false)}
          onSentChange={setWaSent}
        />
      )}

      {confirmingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !deleting && setConfirmingDelete(null)}
        >
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-bold text-ink">Supprimer cet invité ?</h3>
            <p className="mt-2 text-sm text-ink-secondary">
              « {confirmingDelete.name} » sera définitivement supprimé(e), avec sa place à table, ses réponses
              et son pointage. Son lien personnel et son QR ne fonctionneront plus. Cette action est irréversible.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setConfirmingDelete(null)} disabled={deleting} className="btn-outline">Annuler</button>
              <button onClick={() => remove(confirmingDelete.id)} disabled={deleting} className="btn bg-red-600 text-white hover:bg-red-700">
                <Trash2 className="h-4 w-4" />
                {deleting ? 'Suppression…' : 'Supprimer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkTableOpen && (
        <GuestBulkTableModal
          guests={guests.filter((g) => selected.has(g.id))}
          tables={tables}
          assignments={assignments}
          events={events}
          onClose={() => setBulkTableOpen(false)}
          onDone={async (message) => {
            setBulkTableOpen(false);
            await reloadTables();
            setSelected(new Set());
            setSuccess(message);
          }}
        />
      )}

      {openTableId && tables.some((t) => t.id === openTableId) && (
        <TableDetailModal
          table={tables.find((t) => t.id === openTableId)!}
          tables={tables}
          assignments={assignments}
          guests={guests}
          events={events}
          onChanged={reloadTables}
          onGuestsDeleted={(ids) => {
            const gone = new Set(ids);
            setGuests((prev) => prev.filter((g) => !gone.has(g.id)));
            setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
          }}
          onClose={() => setOpenTableId(null)}
        />
      )}

      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !deleting && setBulkDeleteOpen(false)}>
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-bold text-ink">Supprimer {selected.size} invité(s) ?</h3>
            <p className="mt-2 text-sm text-ink-secondary">
              Ils seront définitivement supprimés, avec leur place à table, leurs réponses et leur pointage. Leurs liens
              personnels et leurs QR ne fonctionneront plus. Cette action est irréversible.
            </p>
            <p className="mt-2 max-h-24 overflow-y-auto text-xs text-ink-secondary">
              {guests.filter((g) => selected.has(g.id)).map((g) => g.name).join(', ')}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setBulkDeleteOpen(false)} disabled={deleting} className="btn-outline">Annuler</button>
              <button onClick={removeSelected} disabled={deleting} className="btn bg-red-600 text-white hover:bg-red-700">
                <Trash2 className="h-4 w-4" />
                {deleting ? 'Suppression…' : `Supprimer ${selected.size} invité(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      <SuccessModal open={!!success} message={success} onClose={closeSuccess} />
    </div>
  );
}
