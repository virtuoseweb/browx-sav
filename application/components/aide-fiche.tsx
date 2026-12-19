'use client';
// « Mettre au propre avec l'IA » (AIDE-FICHE-1219) : posé dans le formulaire d'une information, il reformule la question et la réponse écrites par
// l'équipe et les remet dans les champs, modifiables ; « Revenir au texte d'avant » repose l'ancien. Bouton de type button : rien n'est enregistré d'ici.
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { mettreAuPropreFiche } from '../app/(app)/connaissance/commandes-mise-au-propre.ts';
import type { EtatAideFiche } from '../app/(app)/connaissance/commandes-mise-au-propre.ts';
import { AIDE_FICHE } from '../lib/vocabulaire-aide-fiche.ts';

const VIDE: EtatAideFiche = { statut: 'repos', question: '', reponse: '', message: '', version: 0 };

function poser(el: HTMLInputElement | HTMLTextAreaElement | null, v: string): void {
  if (el === null) return;
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function AideFiche({ produit = null }: { produit?: string | null }) {
  const racine = useRef<HTMLDivElement>(null);
  const [etat, lancer, enCours] = useActionState(mettreAuPropreFiche, VIDE);
  const [avant, setAvant] = useState<{ question: string; reponse: string } | null>(null);
  const champs = () => {
    const f = racine.current?.closest('form') ?? null;
    return { q: f?.querySelector<HTMLInputElement>('input[name="question"]') ?? null, r: f?.querySelector<HTMLTextAreaElement>('textarea[name="reponse"]') ?? null };
  };
  const demander = () => {
    const c = champs();
    const f = new FormData();
    f.set('question', c.q?.value ?? '');
    f.set('reponse', c.r?.value ?? '');
    f.set('produit', produit ?? '');
    setAvant({ question: c.q?.value ?? '', reponse: c.r?.value ?? '' });
    startTransition(() => lancer(f));
  };
  const derniere = useRef(0);
  useEffect(() => {
    if (etat.version === derniere.current) return;
    derniere.current = etat.version;
    if (etat.statut !== 'ok') { setAvant(null); return; }
    const c = champs();
    poser(c.q, etat.question);
    poser(c.r, etat.reponse);
    c.r?.focus();
  }, [etat]);
  return (
    <div ref={racine} className="dm-retouches" data-aide-fiche>
      <div className="form-ligne">
        <button type="button" className="bouton bouton-secondaire" onClick={demander} disabled={enCours} data-mettre-au-propre>{enCours ? AIDE_FICHE.enCours : AIDE_FICHE.bouton}</button>
        {avant !== null && etat.statut === 'ok' && !enCours && (
          <button type="button" className="bouton bouton-secondaire" onClick={() => { const c = champs(); poser(c.q, avant.question); poser(c.r, avant.reponse); setAvant(null); }} data-aide-fiche-annuler>{AIDE_FICHE.annuler}</button>
        )}
      </div>
      {etat.statut !== 'repos' && !enCours
        ? <p className={`marge-nulle${etat.statut === 'refus' ? ' dm-raison' : ''}`} role="status" data-aide-fiche-issue={etat.statut}>{etat.message}</p>
        : <p className="caption secondaire marge-nulle">{AIDE_FICHE.aide}</p>}
    </div>
  );
}
