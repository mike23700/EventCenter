import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, ClipboardCopy, Download, Loader2, MessageCircle, PhoneOff, RotateCcw, Share2, SkipForward, Ticket, X } from 'lucide-react';
import type { Guest, TableAssignment, TablePlan, Wedding } from '../../../types/database';
import { buildPassMessage, coupleLabel, defaultPassMessage, guestRef, personalInviteUrl, whatsappLink } from '../../../lib/invitation';
import { generateGuestQrDataUrl } from '../../../lib/guestQr';
import { renderPassImage } from '../../../lib/passImage';
import { weddingTemplate } from '../../../lib/themeLook';

/**
 * Envoi groupé des PASS (QR d'entrée) sur WhatsApp, invité par invité, comme
 * l'envoi des invitations. WhatsApp ne permet pas à un site de joindre une
 * image à un message préparé : on prépare donc l'image du pass (la même que
 * sur le site) et le message, puis :
 *  - ordinateur : « Copier le pass » → « Ouvrir WhatsApp » (message déjà écrit,
 *    conversation de l'invité) → coller l'image (Ctrl+V) → Envoyer ;
 *  - téléphone : « Partager le pass » → WhatsApp → choisir le contact → Envoyer.
 * Le message est personnalisable (mémorisé sur cet appareil) ; les pass envoyés
 * aussi, pour ne pas envoyer deux fois.
 */

const SENT_KEY = 'etan_pass_sent:';
const MSG_KEY = 'etan_pass_message:';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* stockage indisponible : l'envoi fonctionne quand même */
  }
}

export function readPassSent(weddingId: string): Record<string, string> {
  const v = readJson<Record<string, string>>(SENT_KEY + weddingId, {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

const fileName = (g: Guest) => `pass-${g.name.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}.png`;

export default function BulkPassSender({
  wedding,
  guests,
  tables,
  assignments,
  dateLabel,
  onClose,
  onSentChange,
}: {
  wedding: Wedding;
  guests: Guest[];
  tables: TablePlan[];
  assignments: TableAssignment[];
  /** Date affichée sur le pass (comme sur le site). */
  dateLabel: string;
  onClose: () => void;
  onSentChange: (sent: Record<string, string>) => void;
}) {
  const tpl = weddingTemplate(wedding);
  const theme = wedding.theme && typeof wedding.theme === 'object' && !Array.isArray(wedding.theme) ? (wedding.theme as Record<string, unknown>) : {};
  const accent = (theme['primaryColor'] as string) || tpl.palette.accent;
  const couple = coupleLabel(wedding);
  const defaultMsg = defaultPassMessage(wedding.event_type);

  const [template, setTemplate] = useState<string>(() => readJson<string>(MSG_KEY + wedding.id, '') || defaultMsg);
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState<Record<string, string>>(() => readPassSent(wedding.id));
  const sentRef = useRef(sent);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [png, setPng] = useState<{ id: string; blob: Blob; url: string } | null>(null);
  const [building, setBuilding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  // Un seul invité (icône QR de la liste) : fenêtre « Pass de … », même sans numéro et même déjà envoyé.
  const single = guests.length === 1;
  const hasPhone = (g: Guest) => (g.phone ?? '').replace(/\D/g, '').length >= 8;
  const withPhone = useMemo(() => guests.filter(hasPhone), [guests]);
  const noPhone = useMemo(() => guests.filter((g) => !hasPhone(g)), [guests]);
  const queue = withPhone.filter((g) => !sent[g.id] && !skipped.includes(g.id));
  const current = single ? guests[0] : queue[0] ?? null;
  const done = withPhone.filter((g) => sent[g.id]).length;
  const pct = withPhone.length ? Math.round((done / withPhone.length) * 100) : 0;
  const canShareFiles = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function';
  const canCopyImage = typeof window !== 'undefined' && 'ClipboardItem' in window && !!navigator.clipboard?.write && window.isSecureContext;

  const tablesOf = (g: Guest) =>
    assignments
      .filter((a) => a.guest_id === g.id)
      .map((a) => tables.find((t) => t.id === a.table_id))
      .filter((t): t is TablePlan => !!t)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((t) => t.name);

  const messageFor = (g: Guest) =>
    buildPassMessage(
      template,
      {
        nom: g.name,
        couple,
        places: 1 + Math.max(0, g.plus_ones ?? 0),
        tables: tablesOf(g),
        ref: guestRef(g.qr_token),
        lien: personalInviteUrl(wedding.slug, g),
        date: dateLabel,
      },
      wedding.event_type,
    );

  async function buildPng(g: Guest): Promise<Blob> {
    await ensureFonts();
    const qrDataUrl = await generateGuestQrDataUrl(wedding.id, g.qr_token);
    return renderPassImage({
      tpl,
      accent,
      couple,
      dateLabel,
      guestName: g.name,
      persons: 1 + Math.max(0, g.plus_ones ?? 0),
      tables: tablesOf(g),
      reference: guestRef(g.qr_token),
      qrDataUrl,
    });
  }

  // Image du pass de l'invité en cours, préparée à l'avance (aperçu + envoi immédiat).
  useEffect(() => {
    if (!current) return undefined;
    let active = true;
    setBuilding(true);
    setCopied(false);
    setError('');
    buildPng(current)
      .then((blob) => {
        if (!active) return;
        setPng((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { id: current.id, blob, url: URL.createObjectURL(blob) };
        });
      })
      .catch(() => active && setError("Impossible de préparer l'image du pass."))
      .finally(() => active && setBuilding(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  useEffect(() => () => {
    if (png) URL.revokeObjectURL(png.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function saveTemplate(v: string) {
    setTemplate(v);
    writeJson(MSG_KEY + wedding.id, v.trim() === defaultMsg.trim() ? '' : v);
  }

  function markSent(g: Guest) {
    const next = { ...sentRef.current, [g.id]: new Date().toISOString() };
    sentRef.current = next;
    setSent(next);
    writeJson(SENT_KEY + wedding.id, next);
    onSentChange(next);
  }
  function unmark(g: Guest) {
    const next = { ...sentRef.current };
    delete next[g.id];
    sentRef.current = next;
    setSent(next);
    writeJson(SENT_KEY + wedding.id, next);
    onSentChange(next);
  }

  /**
   * Polices du modèle (titres, texte) : chargées sur le site public mais pas dans
   * l'admin. Sans elles, le pass serait dessiné avec une police de remplacement.
   */
  async function ensureFonts() {
    for (const href of tpl.googleFonts) {
      if (href && !document.querySelector(`link[href="${href}"]`)) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        document.head.appendChild(link);
        await new Promise((r) => {
          link.onload = r;
          link.onerror = r;
          setTimeout(r, 4000);
        });
      }
    }
    try {
      await Promise.all([
        document.fonts.load(`96px ${tpl.fonts.display}`),
        document.fonts.load(`600 58px ${tpl.fonts.body}`),
        document.fonts.load(`30px ${tpl.fonts.body}`),
      ]);
    } catch {
      /* police indisponible : celle de remplacement est utilisée */
    }
  }

  const ready = !!(current && png && png.id === current.id);

  /** Ordinateur : l'image du pass dans le presse-papiers, à coller dans WhatsApp. */
  async function copyImage() {
    if (!ready || !png) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.blob })]);
      setCopied(true);
    } catch {
      download();
      setError("Copie de l'image impossible sur ce navigateur : le pass a été téléchargé, glissez-le dans la conversation WhatsApp.");
    }
  }

  function download() {
    if (!png || !current) return;
    const a = document.createElement('a');
    a.href = png.url;
    a.download = fileName(current);
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /** Téléphone : menu de partage (image + message) → WhatsApp → contact. */
  async function share() {
    if (!ready || !png || !current) return;
    const file = new File([png.blob], fileName(current), { type: 'image/png' });
    const data = { files: [file], text: messageFor(current), title: `Pass — ${current.name}` };
    if (!navigator.canShare?.(data)) {
      download();
      return;
    }
    try {
      await navigator.share(data);
      markSent(current);
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') setError('Partage impossible : utilisez « Télécharger » puis envoyez-le dans WhatsApp.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Envoi des pass sur WhatsApp"
        className="flex max-h-[94vh] w-full max-w-2xl flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start gap-3 border-b border-borderlight px-5 py-4">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Ticket className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg font-bold text-ink">{single ? `Pass de ${guests[0].name}` : 'Envoi des pass sur WhatsApp'}</h3>
            <p className="text-xs text-ink-secondary">
              Pour chaque invité : le pass (QR d'entrée) et son message. WhatsApp ne laisse pas un site joindre l'image tout seul :
              {canShareFiles ? ' « Partager le pass » → WhatsApp → choisir le contact.' : ' « Copier le pass », « Ouvrir WhatsApp », puis coller l’image (Ctrl+V) et Envoyer.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-outline !px-2" aria-label="Fermer"><X className="h-4 w-4" /></button>
        </header>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Message personnalisable */}
          <div className="rounded-xl border border-borderlight">
            <button type="button" onClick={() => setEditing(!editing)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm">
              <MessageCircle className="h-4 w-4 text-gold" />
              <span className="flex-1 font-medium text-ink">Message envoyé avec le pass</span>
              <span className="text-xs text-gold underline">{editing ? 'Fermer' : 'Personnaliser'}</span>
            </button>
            {editing && (
              <div className="space-y-2 border-t border-borderlight px-3 py-3">
                <textarea className="input min-h-32 font-sans text-sm" value={template} onChange={(e) => saveTemplate(e.target.value)} />
                <p className="text-[11px] text-ink-secondary">
                  Variables : <code>{'{nom}'}</code> <code>{'{couple}'}</code> <code>{'{places}'}</code> <code>{'{table}'}</code> (« , table 5 » si l'invité est placé)
                  {' '}<code>{'{ref}'}</code> <code>{'{lien}'}</code> (son invitation) <code>{'{date}'}</code>. Mémorisé sur cet appareil.
                </p>
                {template.trim() !== defaultMsg.trim() && (
                  <button type="button" onClick={() => saveTemplate(defaultMsg)} className="inline-flex items-center gap-1 text-xs font-medium text-gold underline">
                    <RotateCcw className="h-3.5 w-3.5" /> Rétablir le message par défaut
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Progression */}
          {!single && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-ink-secondary">
              <span>{done} / {withPhone.length} pass envoyé{done > 1 ? 's' : ''}</span>
              <span>{pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-paper-cream">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
          )}

          {/* Invité en cours */}
          {current ? (
            <div className={`grid gap-4 rounded-xl border border-gold/40 bg-paper-warm p-4 ${single ? 'sm:grid-cols-[14rem,1fr]' : 'sm:grid-cols-[9rem,1fr]'}`}>
              <div className={`mx-auto overflow-hidden rounded-lg border border-borderlight bg-white sm:mx-0 ${single ? 'w-56' : 'w-36'}`}>
                {ready && png ? (
                  <img src={png.url} alt={`Pass de ${current.name}`} className="block h-auto w-full" />
                ) : (
                  <div className="flex aspect-[1080/1680] items-center justify-center etan-shimmer"><Loader2 className="h-5 w-5 animate-spin text-ink-secondary" /></div>
                )}
              </div>
              <div className="min-w-0">
                {single ? (
                  sent[current.id] && <p className="text-xs font-medium text-emerald-700">Pass déjà envoyé le {new Date(sent[current.id]).toLocaleString('fr-FR')}</p>
                ) : (
                  <p className="text-xs uppercase tracking-wide text-ink-secondary">Suivant · {withPhone.length - queue.length + 1} sur {withPhone.length}</p>
                )}
                <p className="mt-1 font-display text-xl font-bold text-ink">{current.name}</p>
                <p className="text-sm text-ink-secondary">{current.phone || 'Pas de numéro : téléchargez le pass pour l’envoyer autrement.'}</p>
                <pre className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white p-2.5 font-sans text-xs text-ink">{messageFor(current)}</pre>

                <div className="mt-3 flex flex-wrap gap-2">
                  {canShareFiles && (
                    <button type="button" onClick={share} disabled={!ready || building} className="btn bg-emerald-600 text-white hover:bg-emerald-700">
                      <Share2 className="h-4 w-4" /> Partager le pass
                    </button>
                  )}
                  {canCopyImage && (
                    <button type="button" onClick={copyImage} disabled={!ready || building} className={canShareFiles ? 'btn-outline' : 'btn bg-emerald-600 text-white hover:bg-emerald-700'}>
                      {copied ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />} {copied ? 'Pass copié' : '1. Copier le pass'}
                    </button>
                  )}
                  {single && (
                    <button type="button" onClick={download} disabled={!ready} className="btn-primary">
                      <Download className="h-4 w-4" /> Télécharger le pass
                    </button>
                  )}
                  {hasPhone(current) && (
                  <a
                    href={whatsappLink(current.phone, messageFor(current))}
                    target="_blank"
                    rel="noreferrer"
                    // Marqué juste APRÈS l'ouverture (changer l'invité affiché pendant le clic modifierait le lien).
                    onClick={() => {
                      const g = current;
                      setTimeout(() => markSent(g), 400);
                    }}
                    className={canShareFiles ? 'btn-outline' : 'btn bg-emerald-600 text-white hover:bg-emerald-700'}
                  >
                    <MessageCircle className="h-4 w-4" /> {canCopyImage && !canShareFiles ? '2. ' : ''}Ouvrir WhatsApp
                    <ChevronRight className="h-4 w-4" />
                  </a>
                  )}
                  {!single && (
                    <>
                      <button type="button" onClick={download} disabled={!ready} className="btn-outline" title="Télécharger l'image du pass">
                        <Download className="h-4 w-4" />
                      </button>
                      <button type="button" onClick={() => setSkipped((s) => [...s, current.id])} className="btn-outline" title="Passer à l'invité suivant">
                        <SkipForward className="h-4 w-4" /> Passer
                      </button>
                    </>
                  )}
                </div>
                {copied && !canShareFiles && (
                  <p className="mt-2 text-xs text-emerald-700">Ouvrez WhatsApp, collez l'image dans la conversation (Ctrl+V), vérifiez le message puis Envoyer.</p>
                )}
                {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-emerald-50 p-4 text-center">
              <Check className="mx-auto h-8 w-8 text-emerald-600" />
              <p className="mt-1 font-medium text-emerald-800">
                {withPhone.length === 0 ? "Aucun invité sélectionné n'a de numéro." : 'Tous les pass ont été envoyés.'}
              </p>
              {skipped.length > 0 && (
                <button type="button" onClick={() => setSkipped([])} className="mt-2 text-xs font-medium text-emerald-800 underline">
                  Reprendre les {skipped.length} invité{skipped.length > 1 ? 's' : ''} passé{skipped.length > 1 ? 's' : ''}
                </button>
              )}
            </div>
          )}

          {/* Liste complète */}
          {!single && (
          <ul className="divide-y divide-borderlight rounded-xl border border-borderlight">
            {withPhone.map((g) => (
              <li key={g.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-full ${sent[g.id] ? 'bg-emerald-500 text-white' : 'bg-paper-cream text-ink-secondary'}`}>
                  {sent[g.id] ? <Check className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink">{g.name}</span>
                {sent[g.id] ? (
                  <button type="button" onClick={() => unmark(g)} className="text-xs text-ink-secondary underline" title="Le remettre dans la file">Renvoyer</button>
                ) : skipped.includes(g.id) ? (
                  <span className="text-xs text-amber-700">Passé</span>
                ) : (
                  <span className="text-xs text-ink-secondary">En attente</span>
                )}
              </li>
            ))}
          </ul>
          )}

          {!single && noPhone.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="flex items-center gap-2 text-sm font-medium text-amber-800">
                <PhoneOff className="h-4 w-4" /> {noPhone.length} invité{noPhone.length > 1 ? 's' : ''} sans numéro
              </p>
              <p className="mt-1 text-xs text-amber-800">
                Ajoutez leur numéro dans la liste, ou téléchargez leur pass (icône QR de la ligne) pour l'envoyer autrement.
              </p>
            </div>
          )}

          <p className="text-[11px] text-ink-secondary">
            Les pass envoyés sont mémorisés sur cet appareil. Le pass est la même image que celle que l'invité obtient sur le site
            (nom, places, table, référence, QR d'entrée).
          </p>
        </div>
      </div>
    </div>
  );
}
