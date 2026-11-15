'use client';
// « Répondre » : réponses types, proposition de réponse et enregistrement d'une réponse type (lot « Répondre »). Ces trois gestes posent ou lisent
// le texte du champ « Votre réponse » (#reponse-texte, components/conversation-client.tsx) ; aucun n'envoie quoi que ce soit : l'envoi reste le
// bouton Envoyer du formulaire. Une variable non remplie (« {prenom} »…) reste écrite dans le texte, est dite sous le champ et coupe le bouton
// Envoyer ; le serveur la refuse aussi (lib/envoi-manuel.ts, validerTexte).
import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { apercuReponse, enregistrerReponse, proposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { EtatEnregistrement, EtatProposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import { remplir, variablesRestantes } from '../lib/variables-reponse.ts';
import type { Valeurs } from '../lib/variables-reponse.ts';
import { REPONDRE } from '../lib/vocabulaire-repondre.ts';

export interface ChoixReponseClient { cle: string; groupe: 'browx' | 'equipe'; titre: string; texte: string }
export type EtatPropositionClient = 'ouverte' | 'coupee' | 'plafond';

const PROPOSER_VIDE: EtatProposer = { statut: 'repos', texte: '', message: '', restantes: [], version: 0 };
const ENREGISTREMENT_VIDE: EtatEnregistrement = { statut: 'repos', apercu: '', messages: [], version: 0 };

const zone = (): HTMLTextAreaElement | null => document.getElementById('reponse-texte') as HTMLTextAreaElement | null;
const filCourant = (): string => (document.querySelector('form[data-envoi-manuel] [name="fil"]') as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';

// Pose un texte dans le champ (modifiable) et prévient les écouteurs (compte des variables restantes).
function poser(texte: string): void {
  const z = zone();
  if (z === null) return;
  z.value = texte;
  z.dispatchEvent(new Event('input', { bubbles: true }));
  z.focus();
}

export function ReponsesTypes({ dossierId, choix, valeurs, proposition }: {
  dossierId: number; choix: ChoixReponseClient[]; valeurs: Valeurs; proposition: EtatPropositionClient;
}) {
  const id = useId();
  const [restantes, setRestantes] = useState<string[]>([]);
  const [dit, setDit] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [brutApercu, setBrutApercu] = useState<string | null>(null);
  const [etatProp, lancerProposition, propEnCours] = useActionState(proposer, PROPOSER_VIDE);
  const [etatApercu, lancerApercu, apercuEnCours] = useActionState(apercuReponse, ENREGISTREMENT_VIDE);
  const [etatEnreg, lancerEnreg, enregEnCours] = useActionState(enregistrerReponse, ENREGISTREMENT_VIDE);
  const titre = useRef<HTMLInputElement>(null);
  const jsonValeurs = JSON.stringify(valeurs);

  // Variables restantes : relues à chaque frappe ; le bouton Envoyer est coupé tant qu'il en reste (le serveur refuse aussi).
  const majRestantes = useCallback(() => {
    const z = zone();
    const r = z === null ? [] : variablesRestantes(z.value);
    setRestantes(r);
    const b = document.querySelector<HTMLButtonElement>('button[data-envoyer]');
    if (b === null) return;
    if (b.dataset.initial === undefined) b.dataset.initial = b.disabled ? 'coupe' : 'ouvert';
    const coupe = r.length > 0 || b.dataset.initial === 'coupe';
    b.disabled = coupe;
    b.setAttribute('aria-disabled', String(coupe));
  }, []);
  useEffect(() => {
    const z = zone();
    if (z === null) return;
    majRestantes();
    z.addEventListener('input', majRestantes);
    return () => z.removeEventListener('input', majRestantes);
  }, [majRestantes]);

  const inserer = (e: ChangeEvent<HTMLSelectElement>) => {
    const c = choix.find((x) => x.cle === e.target.value);
    e.target.value = '';
    if (c === undefined) return;
    poser(remplir(c.texte, valeurs).texte);
    setDit(REPONDRE.insere);
  };

  const demander = () => {
    const f = new FormData();
    f.set('dossier', String(dossierId));
    f.set('fil', filCourant());
    f.set('valeurs', jsonValeurs);
    setDit(null);
    startTransition(() => lancerProposition(f));
  };
  // Le texte proposé est posé une seule fois par réponse du serveur (version).
  const derniere = useRef(0);
  useEffect(() => {
    if (etatProp.version === derniere.current) return;
    derniere.current = etatProp.version;
    if (etatProp.statut === 'ok') poser(etatProp.texte);
  }, [etatProp]);

  const formulaire = (): FormData => {
    const f = new FormData();
    f.set('texte', zone()?.value ?? '');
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
    if (etatEnreg.statut === 'enregistree') { setOuvert(false); setBrutApercu(null); }
  }, [etatEnreg]);

  const raisonProposition = proposition === 'coupee' ? REPONDRE.coupee : proposition === 'plafond' ? REPONDRE.plafond : null;
  // Dernière réponse du serveur entre l'aperçu et l'enregistrement (chaque action compte ses propres versions : à égalité, l'enregistrement est le plus récent).
  const dernier = etatEnreg.version > 0 && etatEnreg.version >= etatApercu.version ? etatEnreg : etatApercu;
  const apercu = dernier.statut === 'apercu' || dernier.statut === 'refus' ? dernier : null;
  const groupes: { groupe: 'browx' | 'equipe'; libelle: string }[] = [{ groupe: 'browx', libelle: REPONDRE.groupeBrowX }, { groupe: 'equipe', libelle: REPONDRE.groupeEquipe }];

  return (
    <div className="dm-outils" data-reponses-types>
      <div className="form-ligne dm-outils-ligne">
        <label className="champ-etiquete dm-choix" htmlFor={`${id}-choix`}>
          <span className="dm-etiquette">{REPONDRE.inserer}</span>
          <select id={`${id}-choix`} className="champ" defaultValue="" onChange={inserer} data-choix-reponse aria-describedby={`${id}-aide`}>
            <option value="" disabled>{REPONDRE.choisir}</option>
            {groupes.map(({ groupe, libelle }) => {
              const liste = choix.filter((c) => c.groupe === groupe);
              return liste.length === 0 ? null : (
                <optgroup key={groupe} label={libelle}>
                  {liste.map((c) => {
                    const manque = remplir(c.texte, valeurs).restantes.length > 0;
                    return <option key={c.cle} value={c.cle}>{manque ? `${c.titre} (${REPONDRE.aCompleter})` : c.titre}</option>;
                  })}
                </optgroup>
              );
            })}
          </select>
        </label>
        <button type="button" className="bouton bouton-secondaire" onClick={demander} disabled={proposition !== 'ouverte' || propEnCours}
          aria-describedby={raisonProposition === null ? undefined : `${id}-raison`} data-proposer>
          {propEnCours ? REPONDRE.proposerEnCours : REPONDRE.proposer}
        </button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} data-enregistrer-type>
          {REPONDRE.enregistrer}
        </button>
      </div>
      <p id={`${id}-aide`} className="caption secondaire marge-nulle">{REPONDRE.aideInserer}</p>
      {raisonProposition !== null && <p id={`${id}-raison`} className="dm-raison marge-nulle" data-raison-proposition>{raisonProposition}</p>}
      <div role="status" className="dm-statut">
        {etatProp.statut === 'ok' && <p className="marge-nulle" data-proposee><span className="dm-badge">{REPONDRE.badgeProposee}</span> {etatProp.message}</p>}
        {etatProp.statut === 'refus' && <p className="dm-raison marge-nulle" data-refus-proposition>{etatProp.message}</p>}
        {dit !== null && etatProp.statut !== 'ok' && <p className="secondaire marge-nulle">{dit}</p>}
        {restantes.length > 0 && <p className="dm-raison marge-nulle" data-variables-restantes>{REPONDRE.restantes(restantes)}</p>}
        {etatEnreg.statut === 'enregistree' && <p className="marge-nulle" data-enregistree>{etatEnreg.messages[0]}</p>}
      </div>
      {ouvert && (
        <div className="dm-enregistrer" data-panneau-enregistrer>
          <label className="champ-etiquete" htmlFor={`${id}-titre`}>
            <span className="dm-etiquette">{REPONDRE.nomReponse}</span>
            <input id={`${id}-titre`} ref={titre} className="champ" type="text" maxLength={80} autoComplete="off" aria-describedby={`${id}-titre-aide`} />
          </label>
          <p id={`${id}-titre-aide`} className="caption secondaire marge-nulle">{REPONDRE.nomAide}</p>
          <div className="form-ligne">
            <button type="button" className="bouton bouton-secondaire" onClick={voirApercu} disabled={apercuEnCours}>
              {apercuEnCours ? REPONDRE.apercuEnCours : REPONDRE.apercuBouton}
            </button>
            <button type="button" className="bouton bouton-secondaire" onClick={() => setOuvert(false)}>{REPONDRE.annuler}</button>
          </div>
          {apercu !== null && (
            <div className="dm-apercu" data-apercu-reponse>
              <p className="dm-etiquette marge-nulle">{REPONDRE.apercuTitre}</p>
              <p className="caption secondaire marge-nulle">{REPONDRE.apercuAide}</p>
              <pre className="dm-rendu">{apercu.apercu}</pre>
              {apercu.statut === 'refus' && <ul className="dm-refus-liste" role="alert">{apercu.messages.map((m) => <li key={m}>{m}</li>)}</ul>}
              {apercu.statut === 'apercu' && (
                <button type="button" className="bouton bouton-principal" onClick={confirmer} disabled={enregEnCours} data-confirmer-enregistrement>
                  {enregEnCours ? REPONDRE.enregistrement : REPONDRE.confirmer}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
