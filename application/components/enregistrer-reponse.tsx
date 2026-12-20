'use client';
// Enregistrer une réponse comme réponse type (lot « Répondre ») : le panneau (nom, aperçu, refus, confirmation) et le bouton posé sur un message de
// l'équipe dans la conversation. Deux usages, un seul panneau : le texte en cours de frappe dans « Votre réponse » (components/reponses-types.tsx,
// `texteDepart` absent) ou le texte propre d'une réponse déjà envoyée (`texteDepart`, une zone modifiable). Rien n'est écrit sans aperçu : le serveur
// refait l'anonymisation et tous les contrôles à l'enregistrement, sur le texte envoyé (commandes-reponses.ts). Aucun envoi n'en dépend.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { apercuReponse, enregistrerReponse } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { EtatEnregistrement } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { Valeurs } from '../lib/variables-reponse.ts';
import { REPONDRE, libelleVariable } from '../lib/vocabulaire-repondre.ts';
import { VARIABLES_REPONSE } from '../lib/variables-reponse.ts';
import { ChampsDynamiques } from './champs-dynamiques.tsx';

const enMajuscule = (t: string): string => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

const ENREGISTREMENT_VIDE: EtatEnregistrement = { statut: 'repos', apercu: '', messages: [], version: 0 };

// Aperçu du texte tel qu'il serait enregistré, refus éventuels (« Pas enregistrée. » en tête : un refus ne se lit jamais comme un succès, réunion du
// 2026-12-17) et rappel de relecture. `onConfirmer` : bouton de confirmation propre (absent si l'aperçu est refusé) ; le panneau ne le passe pas,
// son unique bouton « Enregistrer » devient « Confirmer l'enregistrement ».
export function ApercuEnregistrement({ apercu, refus, enCours, onConfirmer }: { apercu: string; refus: readonly string[]; enCours: boolean; onConfirmer?: () => void }) {
  return (
    <div className="dm-apercu" data-apercu-reponse>
      <p className="dm-etiquette marge-nulle">{REPONDRE.apercuTitre}</p>
      <p className="caption secondaire marge-nulle">{REPONDRE.apercuAide}</p>
      <pre className="dm-rendu">{apercu}</pre>
      <p className="caption secondaire marge-nulle" data-rappel-apercu>{REPONDRE.apercuRappel}</p>
      {refus.length > 0 && (
        <div className="dm-refus" role="alert" data-pas-enregistree>
          <p className="fort marge-nulle">{REPONDRE.pasEnregistree}</p>
          <ul className="dm-refus-liste">{refus.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {refus.length === 0 && onConfirmer !== undefined && (
        <button type="button" className="bouton bouton-principal" onClick={onConfirmer} disabled={enCours} data-confirmer-enregistrement>
          {enCours ? REPONDRE.enregistrement : REPONDRE.confirmer}
        </button>
      )}
    </div>
  );
}

const zoneReponse = (): HTMLTextAreaElement | null => document.getElementById('reponse-texte') as HTMLTextAreaElement | null;

// Réunion du 2026-12-17 (« tu fais juste Entrée… ça marche pas », un refus lu comme un enregistrement, la réponse introuvable ensuite) : un
// formulaire, un seul bouton principal. « Enregistrer » (ou Entrée dans le nom) montre l'aperçu ; s'il passe les contrôles, le même bouton devient
// « Confirmer l'enregistrement ». Un texte modifié après l'aperçu le refait remontrer : rien n'est enregistré sur un texte que l'équipe n'a pas vu.
export function PanneauEnregistrement({ valeurs, texteDepart = null, onEnregistree, onAnnuler }: {
  valeurs: Valeurs; texteDepart?: string | null; onEnregistree: (message: string) => void; onAnnuler: () => void;
}) {
  const id = useId();
  const [brutApercu, setBrutApercu] = useState<string | null>(null);
  const [etatApercu, lancerApercu, apercuEnCours] = useActionState(apercuReponse, ENREGISTREMENT_VIDE);
  const [etatEnreg, lancerEnreg, enregEnCours] = useActionState(enregistrerReponse, ENREGISTREMENT_VIDE);
  const titre = useRef<HTMLInputElement>(null);
  const texte = useRef<HTMLTextAreaElement>(null);
  const jsonValeurs = JSON.stringify(valeurs);

  const texteActuel = (): string => (texteDepart === null ? zoneReponse()?.value ?? '' : texte.current?.value ?? '');
  const formulaire = (): FormData => {
    const f = new FormData();
    f.set('texte', texteActuel());
    f.set('titre', titre.current?.value ?? '');
    f.set('valeurs', jsonValeurs);
    return f;
  };
  // Un texte changé après l'aperçu le rend caduc : le bouton redevient « Enregistrer ».
  useEffect(() => {
    if (texteDepart !== null) return;
    const z = zoneReponse();
    if (z === null) return;
    const caduc = () => setBrutApercu(null);
    z.addEventListener('input', caduc);
    return () => z.removeEventListener('input', caduc);
  }, [texteDepart]);
  useEffect(() => {
    if (etatEnreg.statut === 'enregistree') { setBrutApercu(null); onEnregistree(etatEnreg.messages[0] ?? ''); }
  }, [etatEnreg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dernière réponse du serveur entre l'aperçu et l'enregistrement (chaque action compte ses propres versions : à égalité, l'enregistrement est le plus récent).
  const dernier = etatEnreg.version > 0 && etatEnreg.version >= etatApercu.version ? etatEnreg : etatApercu;
  const apercu = dernier.statut === 'apercu' || dernier.statut === 'refus' ? dernier : null;
  const pret = brutApercu !== null && apercu !== null && apercu.statut === 'apercu';
  const enCours = apercuEnCours || enregEnCours;

  const soumettre = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); // pas de réinitialisation du formulaire par React : le nom et le texte restent
    const f = formulaire();
    const brut = String(f.get('texte'));
    if (pret && brut === brutApercu) { startTransition(() => lancerEnreg(f)); return; }
    setBrutApercu(brut);
    startTransition(() => lancerApercu(f));
  };

  return (
    <form className="dm-enregistrer" onSubmit={soumettre} data-panneau-enregistrer>
      {texteDepart !== null && (
        <label className="champ-etiquete" htmlFor={`${id}-texte`}>
          <span className="dm-etiquette">{REPONDRE.texteReponse}</span>
          <textarea id={`${id}-texte`} ref={texte} className="champ zone dm-zone" rows={8} maxLength={5000} defaultValue={texteDepart}
            onInput={() => setBrutApercu(null)} data-texte-a-enregistrer />
        </label>
      )}
      {texteDepart !== null && (
        <ChampsDynamiques cible="[data-texte-a-enregistrer]" mode="marqueur"
          champs={VARIABLES_REPONSE.map((n) => ({ nom: n, libelle: enMajuscule(libelleVariable(n)) }))} />
      )}
      <label className="champ-etiquete" htmlFor={`${id}-titre`}>
        <span className="dm-etiquette">{REPONDRE.nomReponse}</span>
        <input id={`${id}-titre`} ref={titre} className="champ" type="text" maxLength={80} required autoComplete="off" aria-describedby={`${id}-titre-aide`} />
      </label>
      <p id={`${id}-titre-aide`} className="caption secondaire marge-nulle">{REPONDRE.nomAide}</p>
      {apercu !== null && <ApercuEnregistrement apercu={apercu.apercu} refus={apercu.statut === 'refus' ? apercu.messages : []} enCours={enregEnCours} />}
      {pret && <p className="caption marge-nulle" data-apercu-pret>{REPONDRE.apercuPret}</p>}
      <div className="form-ligne">
        <button type="submit" className="bouton bouton-principal" disabled={enCours} data-enregistrer-panneau={pret ? 'confirmer' : 'apercu'}>
          {enregEnCours ? REPONDRE.enregistrement : apercuEnCours ? REPONDRE.apercuEnCours : pret ? REPONDRE.boutonConfirmer : REPONDRE.boutonEnregistrer}
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={onAnnuler}>{REPONDRE.annuler}</button>
      </div>
    </form>
  );
}

// Bouton discret d'un message de l'équipe dans la conversation : ouvre le panneau, prérempli du texte propre du message (sans l'historique cité).
export function EnregistrerDepuisMessage({ texte, valeurs }: { texte: string; valeurs: Valeurs }) {
  const [ouvert, setOuvert] = useState(false);
  const [dit, setDit] = useState<string | null>(null);
  return (
    <div className="dm-message-geste" data-enregistrer-message>
      {!ouvert && (
        <button type="button" className="bouton bouton-secondaire" onClick={() => { setDit(null); setOuvert(true); }} aria-expanded={false} data-enregistrer-reponse>
          {REPONDRE.enregistrer}
        </button>
      )}
      {ouvert && <PanneauEnregistrement valeurs={valeurs} texteDepart={texte} onAnnuler={() => setOuvert(false)} onEnregistree={(m) => { setOuvert(false); setDit(m); }} />}
      <div role="status" className="dm-statut">{dit !== null && <p className="marge-nulle" data-enregistree>{dit}</p>}</div>
    </div>
  );
}
