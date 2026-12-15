'use client';
// Enregistrer une réponse comme réponse type (lot « Répondre ») : le panneau (nom, aperçu, refus, confirmation) et le bouton posé sur un message de
// l'équipe dans la conversation. Deux usages, un seul panneau : le texte en cours de frappe dans « Votre réponse » (components/reponses-types.tsx,
// `texteDepart` absent) ou le texte propre d'une réponse déjà envoyée (`texteDepart`, une zone modifiable). Rien n'est écrit sans aperçu : le serveur
// refait l'anonymisation et tous les contrôles à l'enregistrement, sur le texte envoyé (commandes-reponses.ts). Aucun envoi n'en dépend.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import { apercuReponse, enregistrerReponse } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { EtatEnregistrement } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { Valeurs } from '../lib/variables-reponse.ts';
import { REPONDRE, libelleVariable } from '../lib/vocabulaire-repondre.ts';
import { VARIABLES_REPONSE } from '../lib/variables-reponse.ts';
import { ChampsDynamiques } from './champs-dynamiques.tsx';

const enMajuscule = (t: string): string => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

const ENREGISTREMENT_VIDE: EtatEnregistrement = { statut: 'repos', apercu: '', messages: [], version: 0 };

// Aperçu du texte tel qu'il serait enregistré, refus éventuels, rappel de relecture et bouton de confirmation (absent si l'aperçu est refusé).
export function ApercuEnregistrement({ apercu, refus, enCours, onConfirmer }: { apercu: string; refus: readonly string[]; enCours: boolean; onConfirmer: () => void }) {
  return (
    <div className="dm-apercu" data-apercu-reponse>
      <p className="dm-etiquette marge-nulle">{REPONDRE.apercuTitre}</p>
      <p className="caption secondaire marge-nulle">{REPONDRE.apercuAide}</p>
      <pre className="dm-rendu">{apercu}</pre>
      <p className="caption secondaire marge-nulle" data-rappel-apercu>{REPONDRE.apercuRappel}</p>
      {refus.length > 0 && <ul className="dm-refus-liste" role="alert">{refus.map((m) => <li key={m}>{m}</li>)}</ul>}
      {refus.length === 0 && (
        <button type="button" className="bouton bouton-principal" onClick={onConfirmer} disabled={enCours} data-confirmer-enregistrement>
          {enCours ? REPONDRE.enregistrement : REPONDRE.confirmer}
        </button>
      )}
    </div>
  );
}

const zoneReponse = (): HTMLTextAreaElement | null => document.getElementById('reponse-texte') as HTMLTextAreaElement | null;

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

  const formulaire = (): FormData => {
    const f = new FormData();
    f.set('texte', texteDepart === null ? zoneReponse()?.value ?? '' : texte.current?.value ?? '');
    f.set('titre', titre.current?.value ?? '');
    f.set('valeurs', jsonValeurs);
    return f;
  };
  const voirApercu = () => {
    const f = formulaire();
    setBrutApercu(String(f.get('texte')));
    startTransition(() => lancerApercu(f));
  };
  const confirmer = () => {
    const f = formulaire();
    // Le texte a changé depuis l'aperçu : on remontre l'aperçu, rien n'est enregistré sur un texte que l'équipe n'a pas vu.
    if (String(f.get('texte')) !== brutApercu) return voirApercu();
    startTransition(() => lancerEnreg(f));
  };
  useEffect(() => {
    if (etatEnreg.statut === 'enregistree') { setBrutApercu(null); onEnregistree(etatEnreg.messages[0] ?? ''); }
  }, [etatEnreg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dernière réponse du serveur entre l'aperçu et l'enregistrement (chaque action compte ses propres versions : à égalité, l'enregistrement est le plus récent).
  const dernier = etatEnreg.version > 0 && etatEnreg.version >= etatApercu.version ? etatEnreg : etatApercu;
  const apercu = dernier.statut === 'apercu' || dernier.statut === 'refus' ? dernier : null;

  return (
    <div className="dm-enregistrer" data-panneau-enregistrer>
      {texteDepart !== null && (
        <label className="champ-etiquete" htmlFor={`${id}-texte`}>
          <span className="dm-etiquette">{REPONDRE.texteReponse}</span>
          <textarea id={`${id}-texte`} ref={texte} className="champ zone dm-zone" rows={8} maxLength={5000} defaultValue={texteDepart} data-texte-a-enregistrer />
        </label>
      )}
      {texteDepart !== null && (
        <ChampsDynamiques cible="[data-texte-a-enregistrer]" mode="marqueur"
          champs={VARIABLES_REPONSE.map((n) => ({ nom: n, libelle: enMajuscule(libelleVariable(n)) }))} />
      )}
      <label className="champ-etiquete" htmlFor={`${id}-titre`}>
        <span className="dm-etiquette">{REPONDRE.nomReponse}</span>
        <input id={`${id}-titre`} ref={titre} className="champ" type="text" maxLength={80} autoComplete="off" aria-describedby={`${id}-titre-aide`} />
      </label>
      <p id={`${id}-titre-aide`} className="caption secondaire marge-nulle">{REPONDRE.nomAide}</p>
      <div className="form-ligne">
        <button type="button" className="bouton bouton-secondaire" onClick={voirApercu} disabled={apercuEnCours} data-voir-apercu>
          {apercuEnCours ? REPONDRE.apercuEnCours : REPONDRE.apercuBouton}
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={onAnnuler}>{REPONDRE.annuler}</button>
      </div>
      {apercu !== null && <ApercuEnregistrement apercu={apercu.apercu} refus={apercu.statut === 'refus' ? apercu.messages : []} enCours={enregEnCours} onConfirmer={confirmer} />}
    </div>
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
