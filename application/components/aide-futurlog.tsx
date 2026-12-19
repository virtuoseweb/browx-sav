'use client';
// Aide IA du ticket Futurlog (AIDE-FUTURLOG-1219) : posée dans le formulaire « Ouvrir un ticket » ou « Répondre à Futurlog » du dossier. « Rédiger avec
// l'IA » (champ vide) ou « Compléter avec l'IA » (champ commencé) remplit le titre et le message du formulaire qui la contient ; « Revenir au texte
// d'avant » repose l'ancien. Les boutons sont de type button : rien n'est envoyé d'ici, l'envoi reste « Envoyer à Futurlog ».
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import { redigerFuturlog } from '../app/(app)/dossiers/[id]/commandes-aide-futurlog.ts';
import type { EtatAideFuturlog } from '../app/(app)/dossiers/[id]/commandes-aide-futurlog.ts';
import { AIDE_FUTURLOG } from '../lib/vocabulaire-aide-futurlog.ts';
import { resteACompleter } from '../../core/a-completer.ts';

const VIDE: EtatAideFuturlog = { statut: 'repos', sujet: '', texte: '', message: '', version: 0 };

type Champs = { texte: HTMLTextAreaElement | null; sujet: HTMLInputElement | null; commande: HTMLInputElement | HTMLSelectElement | null };

function poserValeur(el: HTMLInputElement | HTMLTextAreaElement | null, v: string): void {
  if (el === null) return;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function AideFuturlog({ dossierId, ticket = null }: { dossierId: number; ticket?: string | null }) {
  const id = useId();
  const racine = useRef<HTMLDivElement>(null);
  const [etat, lancer, enCours] = useActionState(redigerFuturlog, VIDE);
  const [consigne, setConsigne] = useState('');
  const [avant, setAvant] = useState<{ sujet: string; texte: string } | null>(null);
  const [commence, setCommence] = useState(false);
  const [crochets, setCrochets] = useState(false);
  const champs = (): Champs => {
    const f = racine.current?.closest('form') ?? null;
    return {
      texte: f?.querySelector<HTMLTextAreaElement>('textarea[name="texte"]') ?? null,
      sujet: f?.querySelector<HTMLInputElement>('input[name="sujet"]') ?? null,
      commande: f?.querySelector<HTMLInputElement | HTMLSelectElement>('[name="commande"]') ?? null,
    };
  };
  // Le libellé suit le champ : « Rédiger » s'il est vide, « Compléter » s'il est commencé ; les crochets à compléter sont signalés.
  useEffect(() => {
    const t = champs().texte;
    if (t === null) return;
    const suivre = () => { setCommence(t.value.trim() !== ''); setCrochets(resteACompleter(t.value)); };
    suivre();
    t.addEventListener('input', suivre);
    return () => t.removeEventListener('input', suivre);
  }, []);
  const demander = () => {
    const c = champs();
    const f = new FormData();
    f.set('dossier', String(dossierId));
    f.set('ticket', ticket ?? '');
    f.set('commande', c.commande?.value ?? '');
    f.set('texte', c.texte?.value ?? '');
    f.set('consigne', consigne);
    setAvant({ sujet: c.sujet?.value ?? '', texte: c.texte?.value ?? '' });
    startTransition(() => lancer(f));
  };
  const derniere = useRef(0);
  useEffect(() => {
    if (etat.version === derniere.current) return;
    derniere.current = etat.version;
    if (etat.statut !== 'ok') { setAvant(null); return; }
    const c = champs();
    if (ticket === null && etat.sujet !== '') poserValeur(c.sujet, etat.sujet);
    poserValeur(c.texte, etat.texte);
    c.texte?.focus();
    setConsigne('');
  }, [etat]);
  return (
    <div ref={racine} className="dm-retouches" data-aide-futurlog={ticket ?? 'nouveau'}>
      <div className="form-ligne dm-outils-ligne">
        <label className="champ-etiquete dm-choix" htmlFor={`${id}-consigne`}>
          <span className="dm-etiquette">{ticket === null ? AIDE_FUTURLOG.consigne : AIDE_FUTURLOG.consigneReponse}</span>
          <input id={`${id}-consigne`} className="champ" value={consigne} maxLength={500} placeholder={ticket === null ? AIDE_FUTURLOG.consigneExemple : AIDE_FUTURLOG.consigneReponseExemple}
            onChange={(e) => setConsigne(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!enCours) demander(); } }} data-consigne-futurlog />
        </label>
        <button type="button" className="bouton bouton-secondaire" onClick={demander} disabled={enCours} data-rediger-futurlog>
          {enCours ? AIDE_FUTURLOG.enCours : commence ? AIDE_FUTURLOG.completer : AIDE_FUTURLOG.rediger}
        </button>
        {avant !== null && etat.statut === 'ok' && !enCours && (
          <button type="button" className="bouton bouton-secondaire" onClick={() => { const c = champs(); if (ticket === null) poserValeur(c.sujet, avant.sujet); poserValeur(c.texte, avant.texte); setAvant(null); }} data-aide-futurlog-annuler>
            {AIDE_FUTURLOG.annuler}
          </button>
        )}
      </div>
      {etat.statut !== 'repos' && !enCours && (
        <p className={`marge-nulle${etat.statut === 'refus' ? ' dm-raison' : ''}`} role="status" data-aide-futurlog-issue={etat.statut}>{etat.message}</p>
      )}
      {crochets && <p className="dm-raison marge-nulle" data-aide-futurlog-crochets>{AIDE_FUTURLOG.aCompleter}</p>}
    </div>
  );
}
