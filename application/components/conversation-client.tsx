'use client';
// Deux gestes de lecture du dossier (docs/design.md §7, chronologie de dossier), côté navigateur, sans aucune donnée lue ici.
// PanneauRepliable : panneau latéral du dossier, ouvert au bureau (≥ 1200 px, où il est collant à droite de la conversation), replié sous
// cette largeur, avant la conversation. Rendu serveur replié (la largeur n'est connue qu'au navigateur) : au bureau, il s'ouvre à
// l'hydratation, dans sa propre colonne, sans déplacer la conversation. Une fois ouvert ou fermé à la main, il garde ce choix.
// TexteMessage : corps d'un message ; replié, un aperçu sans lignes vides ni formule d'appel (lib/conversation.ts), quatre lignes puis
// « Lire la suite » ; déplié, le texte entier tel qu'écrit.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useFormStatus } from 'react-dom';
import type { ReactNode } from 'react';
import { apercuMessage, estLong } from '../lib/conversation.ts';

const LARGE = '(min-width: 1200px)';
const abonner = (avertir: () => void) => {
  const m = window.matchMedia(LARGE);
  m.addEventListener('change', avertir);
  return () => m.removeEventListener('change', avertir);
};

export function PanneauRepliable({ resume, children }: { resume: ReactNode; children: ReactNode }) {
  const large = useSyncExternalStore(abonner, () => window.matchMedia(LARGE).matches, () => false);
  const [choix, setChoix] = useState<boolean | null>(null);
  const ouvert = choix ?? large;
  return (
    <details className="panneau" open={ouvert} onToggle={(e) => { if (e.currentTarget.open !== ouvert) setChoix(e.currentTarget.open); }}>
      <summary className="panneau-resume">{resume}</summary>
      <div className="panneau-corps">{children}</div>
    </details>
  );
}

// Le texte reste du texte (jamais interprété en HTML).
export function TexteMessage({ texte, id }: { texte: string; id: string }) {
  const [entier, setEntier] = useState(false);
  const long = estLong(texte);
  const replie = long && !entier;
  return (
    <>
      <p id={id} data-texte-cliente="" className={`corps-texte${replie ? ' corps-texte-replie' : ''}`}>{replie ? apercuMessage(texte) : texte}</p>
      {long && (
        <button type="button" className="lien-bouton" aria-expanded={entier} aria-controls={id} onClick={() => setEntier(!entier)}>
          {entier ? 'Réduire' : 'Lire la suite'}
        </button>
      )}
    </>
  );
}

// Message cité, replié sous le texte propre du message (lib/fil-citations.ts). Texte seul, jamais interprété en HTML, liens non cliquables.
// Le texte cité reste du texte de cliente (`data-texte-cliente`) : la porte M1 ne le lit pas comme vocabulaire de l'application.
export function CiteRepliee({ texte, id, resume }: { texte: string; id: string; resume: string }) {
  return (
    <details className="reponse-envoyee dm-cite" data-cite="">
      <summary>{resume}</summary>
      <p id={id} data-texte-cliente="" className="corps-texte secondaire">{texte}</p>
    </details>
  );
}

// E-mail d'origine (de la boutique) cité par le premier message : premier élément du fil, replié, avec son étiquette.
export function OrigineFil({ resume, detail, texte, id }: { resume: string; detail: string | null; texte: string; id: string }) {
  return (
    <li className="dm-message dm-origine" data-origine="">
      <details className="reponse-envoyee">
        <summary className="fort">{resume}</summary>
        {detail !== null && <p data-texte-cliente="" className="caption secondaire marge-nulle">{detail}</p>}
        <p id={id} data-texte-cliente="" className="corps-texte secondaire">{texte}</p>
      </details>
    </li>
  );
}

// --- Lot U4 : page d'une demande vue par l'équipe ---

// Notification (docs/design.md §7) : en bas à droite, niveau 4. Une information se ferme seule après 5 s ; une erreur, ou une notification qui porte
// un geste (« Annuler »), reste jusqu'à « Fermer ». Fermée, elle retire ses paramètres de l'adresse : un rechargement ne la remontre pas.
// Placée tôt dans le DOM (après l'en-tête) : le geste est atteint au clavier avant le reste de la page.
// Un geste de la page revient sur la même route (redirection d'une action serveur) : l'arbre est réconcilié, pas remonté. La notification est donc
// clée sur les paramètres de l'adresse : un nouveau retour (même texte qu'avant) la remonte ouverte, avec son minuteur. Adresse sans paramètre
// (fermée, ou retirée après 5 s) : rien, même si la page rendue avant porte encore le texte.
const DUREE_NOTIFICATION_MS = 5_000;
type ProprietesNotification = { texte: string; erreur?: boolean; action?: ReactNode; fermer: string };
export function Notification(p: ProprietesNotification) {
  const cle = useSearchParams().toString();
  if (cle === '') return null;
  return <NotificationOuverte key={cle} {...p} />;
}
function NotificationOuverte({ texte, erreur = false, action, fermer }: ProprietesNotification) {
  const [ouverte, setOuverte] = useState(true);
  const garder = erreur || action !== undefined;
  useEffect(() => {
    if (!ouverte) {
      window.history.replaceState(window.history.state, '', window.location.pathname);
      return;
    }
    if (garder) return;
    const t = window.setTimeout(() => setOuverte(false), DUREE_NOTIFICATION_MS);
    return () => window.clearTimeout(t);
  }, [ouverte, garder]);
  if (!ouverte) return null;
  return (
    <div className={`notification${erreur ? ' notification-erreur' : ''}`} role={erreur ? 'alert' : 'status'} data-notification={erreur ? 'erreur' : 'info'}>
      <p className="notification-texte">{texte}</p>
      <div className="notification-gestes">
        {action}
        <button type="button" className="bouton bouton-secondaire" onClick={() => setOuverte(false)}>{fermer}</button>
      </div>
    </div>
  );
}

// Champ de la réponse : le texte saisi n'est jamais envoyé ailleurs qu'au formulaire. Si l'envoi est refusé (la page revient avec `refus=`), le
// texte tapé revient dans le champ au lieu d'être perdu : il est gardé le temps de l'aller-retour dans la session du navigateur (sessionStorage,
// jamais en base ni dans l'adresse), puis effacé. Une réponse programmée puis annulée revient aussi dans le champ (GarderTexteAnnule, réunion du 21/12).
export function ChampReponse({ cle, id, nom, etiquette, defaut, max, decrit }: {
  cle: string; id: string; nom: string; etiquette: string; defaut: string; max: number; decrit?: string;
}) {
  const champ = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const zone = champ.current;
    if (zone === null) return;
    const q = new URLSearchParams(window.location.search);
    const refuse = q.has('refus') || q.get('manuel') === 'annule';
    try {
      const garde = window.sessionStorage.getItem(cle);
      if (refuse && garde !== null) zone.value = garde;
      window.sessionStorage.removeItem(cle);
    } catch { /* stockage indisponible : rien à rendre */ }
    const garder = () => { try { window.sessionStorage.setItem(cle, zone.value); } catch { /* stockage plein ou refusé */ } };
    zone.form?.addEventListener('submit', garder);
    return () => zone.form?.removeEventListener('submit', garder);
  }, [cle]);
  return (
    <label className="champ-etiquete" htmlFor={id}>
      <span className="dm-etiquette">{etiquette}</span>
      <textarea ref={champ} id={id} name={nom} className="champ zone dm-zone" rows={8} maxLength={max} required defaultValue={defaut} aria-describedby={decrit} />
    </label>
  );
}

// Dans le formulaire « Annuler » d'une réponse programmée : au clic, son texte est gardé sous la clé du champ, qui le reprend au retour de la page.
export function GarderTexteAnnule({ cle, texte }: { cle: string; texte: string }) {
  const ancre = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const attente = ancre.current?.closest<HTMLElement>('[data-attente]');
    // Le bouton « Annuler » de la notification du haut annule le même envoi : même garde.
    const formulaires = [attente?.querySelector('form'), document.querySelector('[data-annuler-notification]')?.closest('form')]
      .filter((f) => f?.querySelector<HTMLInputElement>('input[name="id"]')?.value === attente?.dataset.attente);
    const garder = () => { try { window.sessionStorage.setItem(cle, texte); } catch { /* stockage plein ou refusé */ } };
    for (const f of formulaires) f?.addEventListener('submit', garder);
    return () => { for (const f of formulaires) f?.removeEventListener('submit', garder); };
  }, [cle, texte]);
  return <span ref={ancre} hidden />;
}

// Bouton d'un formulaire d'action : grisé pendant l'envoi (un double clic ne poste pas deux fois). `attributs` : les data-* de repérage.
export function BoutonAction({ children, className, disabled = false, decrit, attributs = {} }: {
  children: ReactNode; className: string; disabled?: boolean; decrit?: string; attributs?: Record<`data-${string}`, string>;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={disabled || pending} aria-disabled={disabled || pending} aria-describedby={decrit} {...attributs}>
      {children}
    </button>
  );
}

// REMBOURSEMENTS-ECRAN-ALLEGE (lot C) : message de retour d'un geste, focalisé à son arrivée (le geste recharge la page avec ?remboursement=…) ; le
// lecteur d'écran le lit, la personne au clavier repart de lui. tabIndex -1 : focalisable par le code seulement, jamais une étape de tabulation.
export function MessageFocalise({ children, className, attributs = {} }: { children: ReactNode; className: string; attributs?: Record<`data-${string}`, string> }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return <p ref={ref} className={className} role="status" tabIndex={-1} {...attributs}>{children}</p>;
}
