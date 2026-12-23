'use client';
// « Répondre » : réponses types, proposition de réponse et enregistrement d'une réponse type (lot « Répondre »). Ces trois gestes posent ou lisent
// le texte du champ « Votre réponse » (#reponse-texte, components/conversation-client.tsx) ; aucun n'envoie quoi que ce soit : l'envoi reste le
// bouton Envoyer du formulaire. Une variable non remplie (« {prenom} »…) reste écrite dans le texte, est dite au-dessus du bouton Envoyer et coupe le bouton
// Envoyer ; le serveur la refuse aussi (lib/envoi-manuel.ts, validerTexte).
import { startTransition, useActionState, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ListeModeles, apercu } from './liste-modeles.tsx';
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
import { RETOUCHE } from '../lib/vocabulaire-retouche.ts';

// Champs posés par leur valeur dans la réponse à cette cliente (jamais e-mail, téléphone ni adresse : rien à recopier dans un message).
const CHAMPS_REPONSE = ['prenom', 'nom', 'numero_commande', 'transporteur', 'numero_suivi', 'lien_suivi'] as const;
const enMajuscule = (t: string): string => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

// Réponses qui disent le colis pas encore livré (préparation, acheminement, point relais : conditions de fait du catalogue, états 30 à 70) :
// signalées et mises en fin de rubrique quand Futurlog dit la commande livrée (état 90).
const PAS_ENCORE_LIVRE = new Set(['T1', 'T10', 'T11', 'T12', 'T19', 'T184', 'T185', 'T187'].map((c) => `modele-${c}`));

export interface ChoixReponseClient { cle: string; groupe: 'browx' | 'equipe'; rubrique: string; titre: string; texte: string }
export type EtatPropositionClient = 'ouverte' | 'coupee' | 'plafond';

const PROPOSER_VIDE: EtatProposer = { statut: 'repos', texte: '', message: '', restantes: [], version: 0 };
const TRADUIRE_VIDE: EtatTraduction = { statut: 'repos', texte: '', message: '', version: 0 };

const zone = (): HTMLTextAreaElement | null => document.getElementById('reponse-texte') as HTMLTextAreaElement | null;
const emplacementManque = (): HTMLElement | null => document.getElementById('reponse-manque'); // app/(app)/dossiers/[id]/vue-equipe.tsx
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

export function ReponsesTypes({ dossierId, choix, valeurs, proposition, langue = null, traduireAuto = false, colisLivre = false }: {
  dossierId: number; choix: ChoixReponseClient[]; valeurs: Valeurs; proposition: EtatPropositionClient;
  colisLivre?: boolean; // Futurlog dit la commande livrée (état 90)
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
  const connues = useRef(valeurs);
  useEffect(() => { connues.current = valeurs; }, [valeurs]);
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
    // Une variable tapée, collée ou restée dans le texte prend sa valeur dès qu'elle est connue ; le curseur reste à sa place.
    if (z !== null) {
      const rempli = remplir(z.value, connues.current).texte;
      if (rempli !== z.value) {
        const curseur = remplir(z.value.slice(0, z.selectionStart), connues.current).texte.length;
        z.value = rempli;
        z.setSelectionRange(curseur, curseur);
      }
    }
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

  // Le texte du champ avant la dernière réponse type insérée : « Revenir au texte d'avant » le repose (une réponse préparée n'est jamais perdue).
  const [avantInsertion, setAvantInsertion] = useState<string | null>(null);
  const inserer = (cle: string) => {
    const c = choix.find((x) => x.cle === cle);
    if (c === undefined) return;
    setAvantInsertion(zone()?.value ?? null);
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
  // Toutes les réponses types, rangées par rubrique ; « à compléter » : une valeur de la cliente manque (le texte la garde entre accolades).
  const elements = useMemo(() => {
    // Réunion du 2026-12-17 (« elle a pas été enregistrée ») : les réponses de l'équipe venaient après les 130 de Brow.X ; elles sont en tête.
    const l = [...choix.filter((c) => c.groupe === 'equipe'), ...choix.filter((c) => c.groupe !== 'equipe')].map((c) => ({
      cle: c.cle, rubrique: c.rubrique, titre: c.titre, apercu: apercu(remplir(c.texte, valeurs).texte), texte: remplir(c.texte, valeurs).texte, aCompleter: remplir(c.texte, valeurs).restantes.length > 0,
      alerte: colisLivre && PAS_ENCORE_LIVRE.has(c.cle) ? REPONDRE.colisDejaLivre : undefined,
    }));
    return [...l.filter((e) => e.alerte === undefined), ...l.filter((e) => e.alerte !== undefined)];
  }, [choix, valeurs, colisLivre]);

  return (
    <div className="dm-outils" data-reponses-types>
      <div className="form-ligne dm-outils-ligne">
        <ListeModeles libelle={REPONDRE.inserer} chercher={REPONDRE.chercher} aucune={REPONDRE.aucune} aCompleter={REPONDRE.aCompleter}
          elements={elements} onChoisir={inserer} remplace="Remplace le texte de « Votre réponse » ; vous pourrez revenir en arrière." />
        {avantInsertion !== null && avantInsertion.trim() !== '' && (
          <button type="button" className="bouton bouton-secondaire" onClick={() => { poser(avantInsertion); setAvantInsertion(null); setDit(null); }} data-revenir-avant-insertion>
            Revenir au texte d’avant
          </button>
        )}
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
        {enregistree !== null && <p className="marge-nulle" data-enregistree>{enregistree}</p>}
      </div>
      {/* La raison à côté du bouton qu'elle coupe : dans le formulaire, au-dessus d'« Envoyer » (cases sans nom, jamais postées). */}
      {restantes.length > 0 && emplacementManque() !== null && createPortal(<Completer restantes={restantes} />, emplacementManque()!)}
      <Retouches dossierId={dossierId} />
      {ouvert && <PanneauEnregistrement valeurs={valeurs} onAnnuler={() => setOuvert(false)} onEnregistree={(m) => { setOuvert(false); setEnregistree(m); }} />}
    </div>
  );
}

// Ce qui manque encore entre accolades (réunion du 2026-12-23) : une case par information ; « Remplir » la pose partout dans le texte, qui peut alors partir.
function Completer({ restantes }: { restantes: string[] }) {
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  const remplirTexte = () => {
    const z = zone();
    if (z !== null) poser(remplir(z.value, saisies as Valeurs).texte);
    setSaisies({});
  };
  return (
    <div data-variables-restantes>
      <p id="reponse-manque-texte" className="dm-raison marge-nulle">{REPONDRE.restantes(restantes)}</p>
      <div className="form-ligne">
        {restantes.map((n) => (
          <label key={n} className="champ-etiquete">
            <span className="dm-etiquette">{enMajuscule(libelleVariable(n))}</span>
            <input className="champ" value={saisies[n] ?? ''} maxLength={300} data-completer={n} onChange={(e) => setSaisies({ ...saisies, [n]: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); remplirTexte(); } }} />
          </label>
        ))}
        <button type="button" className="bouton bouton-secondaire" onClick={remplirTexte} disabled={!restantes.some((n) => (saisies[n] ?? '').trim() !== '')} data-remplir>
          {REPONDRE.remplir}
        </button>
      </div>
    </div>
  );
}

// COPILOTE-1218 (idée 3 de l'audit IA) : « Plus court », « Plus chaleureux » et « Dites à l'IA quoi répondre » réécrivent le texte du champ (réponse
// préparée, réponse type ou texte de l'équipe). Le résultat revient dans le champ, modifiable ; « Revenir au texte d'avant » repose l'ancien. Rien n'est
// envoyé d'ici. REECRITURE-SANS-BLOCAGE-1222 : route /api/retouche (jamais derrière une autre action de la page), consigne gardée tant que le texte
// n'est pas réécrit et reprise d'un clic, texte modifié pendant l'appel gardé dans « Revenir au texte d'avant ».
type GenreRetouche = 'court' | 'chaleureux' | 'consigne';
async function reecrire(corps: { genre: GenreRetouche; texte: string; consigne: string; dossierId: number; fil: string }): Promise<{ ok: boolean; texte: string; message: string }> {
  try {
    const r = await fetch('/api/retouche', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps), cache: 'no-store' });
    const v = await r.json() as { statut?: unknown; texte?: unknown; message?: unknown };
    return { ok: v.statut === 'ok' && typeof v.texte === 'string', texte: typeof v.texte === 'string' ? v.texte : '', message: typeof v.message === 'string' ? v.message : RETOUCHE.indisponible };
  } catch {
    return { ok: false, texte: '', message: RETOUCHE.indisponible };
  }
}

function Retouches({ dossierId }: { dossierId: number }) {
  const id = useId();
  const [enCours, setEnCours] = useState<GenreRetouche | null>(null);
  const [issue, setIssue] = useState<{ ok: boolean; message: string } | null>(null);
  const [consigne, setConsigne] = useState('');
  const [avant, setAvant] = useState<string | null>(null);
  const demander = async (genre: GenreRetouche) => {
    const z = zone();
    if (z === null || enCours !== null || (genre === 'consigne' && consigne.trim() === '')) return;
    setEnCours(genre);
    setIssue(null);
    const r = await reecrire({ genre, texte: z.value, consigne: genre === 'consigne' ? consigne : '', dossierId, fil: filCourant() });
    if (r.ok) {
      setAvant(zone()?.value ?? z.value);
      poser(r.texte);
      // Les passages « À vérifier » de la réponse préparée ne décrivent plus ce texte.
      const perimes = document.querySelector<HTMLElement>('[data-reponse-prete] [data-a-verifier]');
      if (perimes !== null) perimes.hidden = true;
    }
    setIssue(r);
    setEnCours(null);
  };
  return (
    <div className="dm-retouches" data-retouches aria-busy={enCours !== null}>
      <label className="dm-etiquette" htmlFor={`${id}-consigne`}>{RETOUCHE.consigneTitre}</label>
      <div className="form-ligne dm-outils-ligne">
        <textarea id={`${id}-consigne`} className="champ dm-choix dm-consigne" rows={2} value={consigne} maxLength={1500} placeholder={RETOUCHE.consigneExemple}
          onChange={(e) => setConsigne(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void demander('consigne'); } }} data-consigne />
        <button type="button" className="bouton bouton-secondaire" onClick={() => void demander('consigne')} disabled={enCours !== null || consigne.trim() === ''} data-retouche="consigne">
          {enCours === 'consigne' ? RETOUCHE.enCours : RETOUCHE.reecrire}
        </button>
      </div>
      <div className="form-ligne dm-outils-ligne">
        <button type="button" className="bouton bouton-secondaire" onClick={() => void demander('court')} disabled={enCours !== null} data-retouche="court">{enCours === 'court' ? RETOUCHE.enCours : RETOUCHE.plusCourt}</button>
        <button type="button" className="bouton bouton-secondaire" onClick={() => void demander('chaleureux')} disabled={enCours !== null} data-retouche="chaleureux">{enCours === 'chaleureux' ? RETOUCHE.enCours : RETOUCHE.plusChaleureux}</button>
        {avant !== null && enCours === null && (
          <button type="button" className="bouton bouton-secondaire" onClick={() => { poser(avant); setAvant(null); setIssue(null); }} data-retouche-annuler>{RETOUCHE.annuler}</button>
        )}
      </div>
      <p className={`marge-nulle${issue !== null && !issue.ok ? ' dm-raison' : ''}`} role="status" data-retouche-issue={issue === null ? 'repos' : issue.ok ? 'ok' : 'refus'}>{issue?.message ?? ''}</p>
    </div>
  );
}
