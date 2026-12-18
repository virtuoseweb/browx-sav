'use client';
// « Répondre » : réponses types, proposition de réponse et enregistrement d'une réponse type (lot « Répondre »). Ces trois gestes posent ou lisent
// le texte du champ « Votre réponse » (#reponse-texte, components/conversation-client.tsx) ; aucun n'envoie quoi que ce soit : l'envoi reste le
// bouton Envoyer du formulaire. Une variable non remplie (« {prenom} »…) reste écrite dans le texte, est dite sous le champ et coupe le bouton
// Envoyer ; le serveur la refuse aussi (lib/envoi-manuel.ts, validerTexte).
import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { proposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import type { EtatProposer } from '../app/(app)/dossiers/[id]/commandes-reponses.ts';
import { PanneauEnregistrement } from './enregistrer-reponse.tsx';
import { remplir, variablesRestantes } from '../lib/variables-reponse.ts';
import type { Valeurs } from '../lib/variables-reponse.ts';
import { REPONDRE, libelleVariable } from '../lib/vocabulaire-repondre.ts';
import { ChampsDynamiques } from './champs-dynamiques.tsx';
import { traduireReponse } from '../app/(app)/dossiers/[id]/commandes-traduction.ts';
import type { EtatTraduction } from '../app/(app)/dossiers/[id]/commandes-traduction.ts';
import { TRADUCTION } from '../lib/vocabulaire-traduction.ts';
import { retoucherReponse } from '../app/(app)/dossiers/[id]/commandes-retouche.ts';
import type { EtatRetouche } from '../app/(app)/dossiers/[id]/commandes-retouche.ts';
import { RETOUCHE } from '../lib/vocabulaire-retouche.ts';

// Champs posés par leur valeur dans la réponse à cette cliente (jamais e-mail, téléphone ni adresse : rien à recopier dans un message).
const CHAMPS_REPONSE = ['prenom', 'nom', 'numero_commande', 'numero_suivi', 'lien_suivi'] as const;
const enMajuscule = (t: string): string => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

export interface ChoixReponseClient { cle: string; groupe: 'browx' | 'equipe'; titre: string; texte: string }
export type EtatPropositionClient = 'ouverte' | 'coupee' | 'plafond';

const PROPOSER_VIDE: EtatProposer = { statut: 'repos', texte: '', message: '', restantes: [], version: 0 };
const TRADUIRE_VIDE: EtatTraduction = { statut: 'repos', texte: '', message: '', version: 0 };
const RETOUCHE_VIDE: EtatRetouche = { statut: 'repos', texte: '', message: '', version: 0 };

const zone = (): HTMLTextAreaElement | null => document.getElementById('reponse-texte') as HTMLTextAreaElement | null;
const filCourant = (): string => (document.querySelector('form[data-envoi-manuel] [name="fil"]') as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';

// Lot K6 : id de la réponse tirée de ce que le service sait, posté avec le formulaire d'envoi ; le serveur en recalcule l'origine. Vidé dès qu'un
// autre texte est posé (réponse type, proposition d'avant).
function marquerBase(id: number | null): void {
  const c = document.querySelector<HTMLInputElement>('form[data-envoi-manuel] input[name="proposition_base"]');
  if (c !== null) c.value = id === null ? '' : String(id);
}

// Pose un texte dans le champ (modifiable) et prévient les écouteurs (compte des variables restantes).
function poser(texte: string): void {
  const z = zone();
  if (z === null) return;
  z.value = texte;
  z.dispatchEvent(new Event('input', { bubbles: true }));
  z.focus();
}

export function ReponsesTypes({ dossierId, choix, valeurs, proposition, langue = null, traduireAuto = false }: {
  dossierId: number; choix: ChoixReponseClient[]; valeurs: Valeurs; proposition: EtatPropositionClient;
  langue?: string | null; // TRADUCTION-1215 : langue de la cliente (hors français), lue dans la traduction de son dernier message
  traduireAuto?: boolean; // réglage « Répondre dans la langue de la cliente » : réponse type et proposition traduites dans le champ dès qu'elles sont posées
}) {
  const id = useId();
  const [restantes, setRestantes] = useState<string[]>([]);
  const [dit, setDit] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [enregistree, setEnregistree] = useState<string | null>(null);
  const [etatProp, lancerProposition, propEnCours] = useActionState(proposer, PROPOSER_VIDE);
  const jsonValeurs = JSON.stringify(valeurs);
  // TRADUCTION-1215 : « Traduire en <langue> » pose la traduction dans le champ ; « Revenir au français » repose le texte d'avant.
  const [etatTrad, lancerTraduction, tradEnCours] = useActionState(traduireReponse, TRADUIRE_VIDE);
  const [francaisAvant, setFrancaisAvant] = useState<string | null>(null);
  const traduireLeChamp = () => {
    const z = zone();
    if (z === null || langue === null) return;
    const f = new FormData();
    f.set('texte', z.value);
    f.set('vers', langue);
    setFrancaisAvant(z.value);
    setDit(null);
    startTransition(() => lancerTraduction(f));
  };
  const derniereTrad = useRef(0);
  useEffect(() => {
    if (etatTrad.version === derniereTrad.current) return;
    derniereTrad.current = etatTrad.version;
    if (etatTrad.statut === 'ok') poser(etatTrad.texte);
    else setFrancaisAvant(null);
  }, [etatTrad]);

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
    marquerBase(null);
    setDit(REPONDRE.insere);
    if (traduireAuto) traduireLeChamp();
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
    if (etatProp.statut === 'ok') { poser(etatProp.texte); marquerBase(etatProp.base?.ligneId ?? null); if (traduireAuto) traduireLeChamp(); }
  }, [etatProp]);

  const raisonProposition = proposition === 'coupee' ? REPONDRE.coupee : proposition === 'plafond' ? REPONDRE.plafond : null;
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
        {langue !== null && (francaisAvant !== null && etatTrad.statut === 'ok' && !tradEnCours
          ? <button type="button" className="bouton bouton-secondaire" onClick={() => { poser(francaisAvant); setFrancaisAvant(null); }} data-revenir-francais>{TRADUCTION.revenirFrancais}</button>
          : <button type="button" className="bouton bouton-secondaire" onClick={traduireLeChamp} disabled={tradEnCours} data-traduire-reponse={langue}>
            {tradEnCours ? TRADUCTION.traduireEnCours : TRADUCTION.traduireReponse(langue)}
          </button>)}
        <button type="button" className="bouton bouton-secondaire" onClick={() => { setEnregistree(null); setOuvert((o) => !o); }} aria-expanded={ouvert} data-enregistrer-type>
          {REPONDRE.enregistrer}
        </button>
      </div>
      <p id={`${id}-aide`} className="caption secondaire marge-nulle">{REPONDRE.aideInserer}</p>
      {langue !== null && <p className="caption secondaire marge-nulle" data-aide-traduction>{TRADUCTION.aideReponse(langue)}</p>}
      {etatTrad.statut !== 'repos' && etatTrad.message !== '' && (
        <p className={`marge-nulle${etatTrad.statut === 'refus' ? ' dm-raison' : ''}`} role="status" data-traduction={etatTrad.statut}>{etatTrad.message}</p>
      )}
      <ChampsDynamiques cible="#reponse-texte" mode="valeur" titre="Insérer dans votre réponse"
        champs={CHAMPS_REPONSE.map((n) => ({ nom: n, libelle: enMajuscule(libelleVariable(n)), valeur: valeurs[n] ?? null }))} />
      {raisonProposition !== null && <p id={`${id}-raison`} className="dm-raison marge-nulle" data-raison-proposition>{raisonProposition}</p>}
      <div role="status" className="dm-statut">
        {etatProp.statut === 'ok' && <p className="marge-nulle" data-proposee={etatProp.base ? 'base' : 'ia'}><span className="dm-badge">{etatProp.base ? REPONDRE.badgeBase : REPONDRE.badgeProposee}</span> {etatProp.message}</p>}
        {etatProp.statut === 'ok' && etatProp.base && etatProp.base.informations.length > 0 && (
          <div className="dm-informations" data-informations-utilisees>
            <span className="dm-etiquette">{REPONDRE.informationsUtilisees}</span>
            <ul className="marge-nulle">
              {etatProp.base.informations.map((i) => (
                <li key={i.id}><a href={`/connaissance/${i.id}`}>{i.question}</a>{i.aVerifier && <> <span className="marqueur etat-attention">{REPONDRE.informationAVerifier}</span></>}</li>
              ))}
            </ul>
          </div>
        )}
        {etatProp.statut === 'refus' && <p className="dm-raison marge-nulle" data-refus-proposition>{etatProp.message}</p>}
        {dit !== null && etatProp.statut !== 'ok' && <p className="secondaire marge-nulle">{dit}</p>}
        {restantes.length > 0 && <p className="dm-raison marge-nulle" data-variables-restantes>{REPONDRE.restantes(restantes)}</p>}
        {enregistree !== null && <p className="marge-nulle" data-enregistree>{enregistree}</p>}
      </div>
      <Retouches />
      {ouvert && <PanneauEnregistrement valeurs={valeurs} onAnnuler={() => setOuvert(false)} onEnregistree={(m) => { setOuvert(false); setEnregistree(m); }} />}
    </div>
  );
}

// COPILOTE-1218 (idée 3 de l'audit IA) : « Plus court », « Plus chaleureux » et « Dites-lui… » réécrivent le texte du champ (réponse prête, réponse
// type ou texte de l'équipe). Le résultat revient dans le champ, modifiable ; « Revenir au texte d'avant » repose l'ancien. Rien n'est envoyé d'ici.
function Retouches() {
  const id = useId();
  const [etat, lancer, enCours] = useActionState(retoucherReponse, RETOUCHE_VIDE);
  const [consigne, setConsigne] = useState('');
  const [avant, setAvant] = useState<string | null>(null);
  const demander = (genre: 'court' | 'chaleureux' | 'consigne') => {
    const z = zone();
    if (z === null) return;
    const f = new FormData();
    f.set('genre', genre);
    f.set('texte', z.value);
    f.set('consigne', genre === 'consigne' ? consigne : '');
    setAvant(z.value);
    startTransition(() => lancer(f));
  };
  const derniere = useRef(0);
  useEffect(() => {
    if (etat.version === derniere.current) return;
    derniere.current = etat.version;
    if (etat.statut === 'ok') { poser(etat.texte); setConsigne(''); } else setAvant(null);
  }, [etat]);
  return (
    <div className="dm-retouches" data-retouches>
      <div className="form-ligne dm-outils-ligne">
        <button type="button" className="bouton bouton-secondaire" onClick={() => demander('court')} disabled={enCours} data-retouche="court">{RETOUCHE.plusCourt}</button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => demander('chaleureux')} disabled={enCours} data-retouche="chaleureux">{RETOUCHE.plusChaleureux}</button>
        <label className="champ-etiquete dm-choix" htmlFor={`${id}-consigne`}>
          <span className="dm-etiquette">{RETOUCHE.consigne}</span>
          <input id={`${id}-consigne`} className="champ" value={consigne} maxLength={500} placeholder={RETOUCHE.consigneExemple}
            onChange={(e) => setConsigne(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (consigne.trim() !== '') demander('consigne'); } }} data-consigne />
        </label>
        <button type="button" className="bouton bouton-secondaire" onClick={() => demander('consigne')} disabled={enCours || consigne.trim() === ''} data-retouche="consigne">
          {enCours ? RETOUCHE.enCours : RETOUCHE.reecrire}
        </button>
        {avant !== null && etat.statut === 'ok' && !enCours && (
          <button type="button" className="bouton bouton-secondaire" onClick={() => { poser(avant); setAvant(null); }} data-retouche-annuler>{RETOUCHE.annuler}</button>
        )}
      </div>
      {etat.statut !== 'repos' && !enCours && (
        <p className={`marge-nulle${etat.statut === 'refus' ? ' dm-raison' : ''}`} role="status" data-retouche-issue={etat.statut}>{etat.message}</p>
      )}
    </div>
  );
}
