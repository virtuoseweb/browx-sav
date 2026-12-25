// Fiche de feu vert du remboursement (H9, tranche 5 ; store/remboursements.ts, core/remboursement.ts). Composant pur, rendu par ses tests sans la page :
// la page (liste /remboursements ou page d'une demande) lit les fiches et passe les actions (app/(app)/remboursements/commandes-remboursement.ts).
// La fiche dit pourquoi, pour quelle commande, quel montant et d'après quelle règle. Gestes sur une fiche à valider : « Je valide ce remboursement »
// (case de confirmation), « Je refuse » (motif, replié) et « Plus lieu d'être » (replié). Validée, elle donne la marche à suivre dans Shopify puis
// « Je l'ai fait dans Shopify », et, repliés, « Annuler ma validation » (rien remboursé) et « Plus lieu d'être ». Aucun bouton ne
// rembourse : rien ne part vers Shopify depuis l'application. Une fiche d'essai se lit sans aucun geste.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { GESTE, REMBOURSEMENT } from '../lib/vocabulaire-equipe.ts';
import { parLeService } from '../lib/gestes-ecran.ts';
import type { ModeRemboursement, ReponseRendue } from '../lib/gestes-ecran.ts';
import { BoutonAction, MessageFocalise } from './conversation-client.tsx';
import { ReponseRemboursement } from './reponse-remboursement.tsx';
import type { ReponseDeFiche } from '../lib/reponse-remboursement.ts';
import { euros, MOTIF_REFUS_MAX, MOTIF_REFUS_MIN } from '../../core/remboursement.ts';
import type { EtatFiche } from '../../core/remboursement.ts';
import type { FicheLue } from '../../store/remboursements.ts';

type Action = (donnees: FormData) => void | Promise<void>;
// `annuler` et `sansObjet` (lot C) : annuler une validation faite par erreur, clore une fiche devenue sans objet.
export interface ActionsRemboursement { valider: Action; refuser: Action; faite: Action; annuler: Action; sansObjet: Action }

const FAMILLE: Record<EtatFiche, Famille> = { a_valider: 'etat-attention', a_faire_shopify: 'etat-attention', faite: 'etat-envoi', refusee: 'etat-ombre', sans_objet: 'etat-clos', rembourse_en_cours: 'etat-attention', ambigu: 'etat-attention' };

// Retours de `?remboursement=` : liste fermée ; un code inconnu dit seulement que le geste n'a pas abouti.
export const retourRemboursement = (code: string | null): { texte: string; erreur: boolean } | null =>
  code === null || code === '' ? null : Object.hasOwn(REMBOURSEMENT.retours, code) ? REMBOURSEMENT.retours[code as keyof typeof REMBOURSEMENT.retours] : REMBOURSEMENT.retourInconnu;

// Après un geste, le focus revient sur ce message (MessageFocalise, côté navigateur) : la personne au clavier ou au lecteur d'écran l'entend tout de suite.
export function MessageRetour({ code }: { code: string | null }) {
  const r = retourRemboursement(code);
  if (r === null) return null;
  return (
    <MessageFocalise className={`message-etat ${r.erreur ? 'etat-attention' : 'etat-envoi'}`}
      attributs={{ 'data-retour-remboursement': code !== null && Object.hasOwn(REMBOURSEMENT.retours, code) ? code : 'inconnu' }}>{r.texte}</MessageFocalise>
  );
}

export interface PropsFicheRemboursement {
  f: FicheLue;
  lienShopify: string | null; // adresse de la commande dans l'administration Shopify (lib/business.ts adresseShopify), null sans boutique
  retour: string; // chemin où revenir après un geste (liste fermée côté serveur)
  quand: (d: Date) => string;
  actions: ActionsRemboursement;
  lienDemande?: boolean; // liste : lien vers la demande
  // Revue adverse du lot C : la personne connectée (adresse de la session) et son rôle. Une fiche validée ne se défait que par la personne qui l'a
  // validée ou par l'administration (garde côté serveur, store/remboursements.ts) ; les autres lisent qui peut le faire.
  moi?: string;
  admin?: boolean;
  // H12 b, lot F : fiche née d'une annulation faite par le service (store/gestes.ts annulationFaiteDeFiche) : la réponse à la cliente (T53), montrée
  // AVANT « Je l'ai fait dans Shopify » comme modèle : elle ne part pas seule (H12-T53-PLANIFICATION, commandes-remboursement.ts).
  reponseApres?: ReponseRendue | null;
  // H13 : qui rembourse cette fiche (lib/gestes-ecran.ts modeRemboursement) : une personne dans Shopify (défaut), le service après « Je valide », ou
  // le service seul. Quand le service rembourse, aucune marche à suivre ni « Je l'ai fait dans Shopify » : jamais deux remboursements.
  mode?: ModeRemboursement;
  rendue?: string | null; // code laissé par le service quand il rend la fiche à une personne (mode `rendue`)
  // PD-REMBOURSEMENT-AUTO : position automatique mais une limite de remboursement manque (lib/gestes-ecran.ts plafondNonFixe) : « Bloqué ».
  plafondNonFixe?: boolean;
  // REMBOURSER-ET-PREVENIR-1225 : l'e-mail à la cliente, vu avant « Je valide » (`proposee`), puis son sort (`liee`) ; `formulaire` : montant à saisir ici (aucune règle ne le fixe).
  reponse?: ReponseDeFiche | null;
  formulaire?: ReactNode;
}

// État du remboursement d'une fiche ouverte, en une ligne (PD-REMBOURSEMENT-AUTO, 2026-11-23) : le service la remboursera seul, elle attend une
// confirmation (« Je valide » ou « Je l'ai fait dans Shopify »), ou elle est bloquée parce qu'une limite n'est pas fixée. Même règle que l'exécuteur.
export type EtatDuRemboursement = 'auto' | 'confirmation' | 'bloque';
export function etatDuRemboursement(f: Pick<FicheLue, 'etat' | 'simulee' | 'montantProposeCentimes'>, mode: ModeRemboursement, plafondNonFixe: boolean): EtatDuRemboursement | null {
  if (f.simulee || (f.etat !== 'a_valider' && f.etat !== 'a_faire_shopify')) return null;
  if (mode === 'service_seul' && f.montantProposeCentimes !== null) return 'auto';
  if (plafondNonFixe && mode !== 'rendue') return 'bloque';
  return 'confirmation';
}

// REMBOURSEMENTS-ECRAN-ALLEGE (lot C) : une fiche se lit d'un coup d'œil, la commande en titre (display-sm), son état, pourquoi en une phrase, le
// montant, puis une seule action principale. Le calcul, ce qui est déjà remboursé, les manques et la source se déplient sous « Le détail du calcul » ;
// le refus se déplie derrière « Je refuse » ; les gestes rares (annuler ma validation, plus lieu d'être) derrière leur propre bouton.
export function FicheRemboursement({ f, lienShopify, retour, quand, actions, lienDemande = false, moi = '', admin = false, reponseApres = null, mode = 'personne', rendue = null, plafondNonFixe = false, reponse = null, formulaire = null }: PropsFicheRemboursement) {
  const regle = REMBOURSEMENT.regles[f.regle];
  const etatRemb = etatDuRemboursement(f, mode, plafondNonFixe);
  const montant = f.montantProposeCentimes === null ? null : euros(f.montantProposeCentimes);
  const idTitre = `titre-remboursement-${f.id}`;
  return (
    <article className="carte dm-fiche" aria-labelledby={idTitre} data-fiche-remboursement={f.id} data-etat={f.etat} data-essai={f.simulee ? '' : undefined}>
      <div className="dm-entete-gestes">
        <h3 id={idTitre} className="display-sm marge-nulle">{REMBOURSEMENT.commande(f.commande)}</h3>
        <Marqueur famille={f.simulee ? 'etat-ombre' : FAMILLE[f.etat]}>{f.simulee ? REMBOURSEMENT.essai : f.etat === 'a_faire_shopify' && parLeService(mode) && f.montantProposeCentimes !== null ? REMBOURSEMENT.etatParLeService : REMBOURSEMENT.etat[f.etat]}</Marqueur>
      </div>
      <p className="marge-nulle" data-pourquoi>{f.regle === 'demande_equipe' && f.demandeePar && f.motifDemande ? REMBOURSEMENT.demandeePar(f.demandeePar, f.motifDemande) : regle.pourquoi}</p>
      {f.regle === 'demande_equipe' && !f.simulee && (reponse === null || (reponse.proposee === null && reponse.liee === null)) && <p className="caption secondaire marge-nulle" data-reponse-a-ecrire>{REMBOURSEMENT.reponseAEcrire}</p>}
      {formulaire === null && <p className="marge-nulle" data-montant={f.montantProposeCentimes ?? ''}><span className="dm-etiquette">{REMBOURSEMENT.montant} : </span><span className="fort">{montant ?? (f.simulee ? REMBOURSEMENT.montantEssai : REMBOURSEMENT.montantAFixer)}</span></p>}
      {etatRemb !== null && formulaire === null && <p className={`marge-nulle fort${etatRemb === 'bloque' ? ' message-etat etat-attention' : ''}`} data-etat-remboursement={etatRemb}>{REMBOURSEMENT.etatDuRemboursement[etatRemb]}</p>}
      {lienDemande && <Link href={`/dossiers/${f.dossierId}`} className="caption">{REMBOURSEMENT.voirDemande}</Link>}
      {f.simulee ? <p className="caption secondaire marge-nulle">{REMBOURSEMENT.aideEssais}</p> : <Gestes f={f} lienShopify={lienShopify} retour={retour} quand={quand} actions={actions} montant={montant} moi={moi} admin={admin} reponseApres={reponseApres} mode={mode} rendue={rendue} reponse={reponse} formulaire={formulaire} />}
      <details className="dm-details" data-detail-calcul>
        <summary className="dm-details-resume">{REMBOURSEMENT.detail}</summary>
        <div className="pile">
          <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSEMENT.calcul} : </span>{regle.calcul}</p>
          <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSEMENT.dejaRembourse} : </span>{f.dejaRembourseCentimes === null ? REMBOURSEMENT.inconnu : euros(f.dejaRembourseCentimes)}</p>
          {f.manques.length > 0 && (
            <p className="caption secondaire marge-nulle" data-manques>{REMBOURSEMENT.manques} {f.manques.map((m) => REMBOURSEMENT.manque[m]).join(', ')}.</p>
          )}
          <p className="caption secondaire marge-nulle">{REMBOURSEMENT.source}</p>
        </div>
      </details>
    </article>
  );
}

// Geste rare derrière son bouton (motif de « C'est réglé », demandes.css .dm-regle-confirmer) : le bouton déplie la question, seul le second bouton poste.
export function GesteReplie({ resume, cle, children }: { resume: string; cle: string; children: ReactNode }) {
  return (
    <details className="dm-regle-confirmer" data-geste-replie={cle}>
      <summary className="bouton bouton-secondaire">{resume}</summary>
      {children}
    </details>
  );
}

function Gestes({ f, lienShopify, retour, quand, actions, montant, moi = '', admin = false, reponseApres = null, mode = 'personne', rendue = null, reponse = null, formulaire = null }: Omit<PropsFicheRemboursement, 'lienDemande'> & { montant: string | null }) {
  const parService = parLeService(mode) && montant !== null;
  const avisRendue = mode === 'rendue'
    ? <p className="message-etat etat-attention marge-nulle" role="status" data-rendue={rendue ?? ''}>{REMBOURSEMENT.rendue((rendue === null ? undefined : REMBOURSEMENT.rendueDe[rendue]) ?? REMBOURSEMENT.rendueAutre)}</p>
    : null;
  const sortReponse = reponse?.liee == null ? null : <p className="marge-nulle" data-reponse-liee={reponse.liee}>{REMBOURSEMENT.reponseLiee[reponse.liee]}</p>;
  const cache = (
    <>
      <input type="hidden" name="id" value={f.id} />
      <input type="hidden" name="retour" value={retour} />
    </>
  );
  const sansObjet = (
    <GesteReplie resume={REMBOURSEMENT.sansObjet} cle="sans_objet">
      <form action={actions.sansObjet} className="formulaire" data-geste="sans_objet">
        {cache}
        <label className="dm-fiche-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>{f.etat === 'a_faire_shopify' ? REMBOURSEMENT.sansObjetConfirmeValidee : REMBOURSEMENT.sansObjetConfirme}</span>
        </label>
        <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-sans-objet-remboursement': String(f.id) }}>{REMBOURSEMENT.sansObjetBouton}</BoutonAction>
      </form>
    </GesteReplie>
  );
  if (f.etat === 'a_valider') {
    const idMotif = `motif-remboursement-${f.id}`;
    return (
      <>
        {avisRendue}
        {formulaire ?? <form action={actions.valider} className="formulaire" data-geste="valider">
          {cache}
          {reponse?.proposee != null && <ReponseRemboursement r={reponse.proposee} id={`fiche-${f.id}`} />}
          <label className="dm-fiche-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>{REMBOURSEMENT.confirme}</span>
          </label>
          <BoutonAction className="bouton bouton-principal" attributs={{ 'data-valider-remboursement': String(f.id) }}>{REMBOURSEMENT.valider}</BoutonAction>
          <p className="caption secondaire marge-nulle" data-qui-rembourse={parService ? mode : 'personne'}>
            {parService ? (mode === 'service_seul' ? REMBOURSEMENT.serviceSeul(montant) : REMBOURSEMENT.serviceAuClic(montant)) : REMBOURSEMENT.rienNePart}
          </p>
        </form>}
        <div className="dm-entete-gestes">
          <GesteReplie resume={REMBOURSEMENT.refuser} cle="refuser">
            <form action={actions.refuser} className="formulaire" data-geste="refuser">
              {cache}
              <label className="champ-etiquete" htmlFor={idMotif}>
                <span className="dm-etiquette">{REMBOURSEMENT.motif}</span>
              </label>
              <textarea id={idMotif} name="motif" className="champ zone" rows={3} minLength={MOTIF_REFUS_MIN} maxLength={MOTIF_REFUS_MAX} required aria-describedby={`${idMotif}-aide`} />
              <p id={`${idMotif}-aide`} className="caption secondaire marge-nulle">{REMBOURSEMENT.motifAide}</p>
              <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-refuser-remboursement': String(f.id) }}>{REMBOURSEMENT.envoyerRefus}</BoutonAction>
            </form>
          </GesteReplie>
          {sansObjet}
        </div>
      </>
    );
  }
  if (f.etat === 'a_faire_shopify') {
    return (
      <>
        <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar ?? '', quand(f.valideeLe!))}</p>
        {sortReponse}
        {avisRendue}
        {parService ? <p className="marge-nulle" data-qui-rembourse={mode}>{REMBOURSEMENT.serviceVaRembourser(montant)}</p> : <section aria-label={REMBOURSEMENT.marche}>
          <p className="dm-etiquette marge-nulle">{REMBOURSEMENT.marche}</p>
          <ol data-marche-a-suivre>{REMBOURSEMENT.etapes(montant).map((e) => <li key={e}>{e}</li>)}</ol>
          {lienShopify === null
            ? <p className="caption secondaire marge-nulle">{REMBOURSEMENT.sansLien}</p>
            : <a href={lienShopify} target="_blank" rel="noopener noreferrer" data-lien-shopify>{REMBOURSEMENT.ouvrirShopify}</a>}
        </section>}
        {reponseApres !== null && (
          <details className="dm-details" data-reponse-apres={reponseApres.etat}>
            <summary className="dm-details-resume">{GESTE.reponsePrete} : {GESTE.voirReponse.toLocaleLowerCase('fr-FR')}</summary>
            <div className="pile">
              <p className="caption secondaire marge-nulle">{GESTE.partira.remboursement}</p>
              {reponseApres.etat === 'ok'
                ? <pre className="dm-rendu">{reponseApres.texte}</pre>
                : <p className="marge-nulle">{GESTE.reponseIllisible}</p>}
            </div>
          </details>
        )}
        {!parService && (
          <form action={actions.faite} className="formulaire" data-geste="faite">
            {cache}
            <BoutonAction className="bouton bouton-principal" attributs={{ 'data-remboursement-fait': String(f.id) }}>{REMBOURSEMENT.fait}</BoutonAction>
          </form>
        )}
        {admin || (f.valideePar ?? '').trim().toLowerCase() === moi.trim().toLowerCase() ? (
          <div className="dm-entete-gestes">
            <GesteReplie resume={REMBOURSEMENT.annuler} cle="annuler">
              <form action={actions.annuler} className="formulaire" data-geste="annuler">
                {cache}
                <label className="dm-fiche-case">
                  <input type="checkbox" name="confirme" value="oui" required />
                  <span>{REMBOURSEMENT.annulerConfirme}</span>
                </label>
                <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-annuler-remboursement': String(f.id) }}>{REMBOURSEMENT.annulerBouton}</BoutonAction>
              </form>
            </GesteReplie>
            {sansObjet}
          </div>
        ) : <p className="caption secondaire marge-nulle" data-reserve-validatrice>{parService ? REMBOURSEMENT.reserveValidatriceService(f.valideePar ?? '') : REMBOURSEMENT.reserveValidatrice(f.valideePar ?? '')}</p>}
      </>
    );
  }
  if (f.etat === 'faite') {
    return (
      <>
        <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar ?? '', quand(f.valideeLe!))}</p>
        <p className="marge-nulle">{f.faitePar === null ? REMBOURSEMENT.faiteService(quand(f.faiteLe ?? f.creeLe)) : REMBOURSEMENT.faite(f.faitePar, quand(f.faiteLe!))}</p>
        {sortReponse}
        {f.differenceRelueCentimes !== null && <p className="marge-nulle" data-difference-relue={f.differenceRelueCentimes}>{REMBOURSEMENT.differenceRelue(euros(f.differenceRelueCentimes))}</p>}
      </>
    );
  }
  // H13 : remboursement demandé par le service (issue relue au créneau suivant) ou issue inconnue (jamais redemandé) : dits, sans geste.
  if (f.etat === 'rembourse_en_cours' || f.etat === 'ambigu') {
    return (
      <>
        {f.valideePar !== null && f.valideeLe !== null && <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar, quand(f.valideeLe))}</p>}
        <p className={`marge-nulle${f.etat === 'ambigu' ? ' message-etat etat-attention' : ''}`} data-etat-service={f.etat}>
          {f.etat === 'ambigu' ? REMBOURSEMENT.ambiguService : REMBOURSEMENT.enCoursService}
        </p>
        {f.etat === 'ambigu' && (lienShopify === null
          ? <p className="caption secondaire marge-nulle">{REMBOURSEMENT.sansLien}</p>
          : <a href={lienShopify} target="_blank" rel="noopener noreferrer" data-lien-shopify>{REMBOURSEMENT.ouvrirShopify}</a>)}
      </>
    );
  }
  if (f.etat === 'sans_objet') {
    return (
      <>
        {f.valideePar !== null && f.valideeLe !== null && <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar, quand(f.valideeLe))}</p>}
        <p className="marge-nulle">{REMBOURSEMENT.closeSansObjet(f.sansObjetPar ?? '', quand(f.sansObjetLe!))}</p>
      </>
    );
  }
  return (
    <>
      <p className="marge-nulle">{REMBOURSEMENT.refusee(f.refuseePar ?? '', quand(f.refuseeLe!))}</p>
      {f.motifRefus !== null && <p className="caption secondaire marge-nulle">{REMBOURSEMENT.motifDit(f.motifRefus)}</p>}
    </>
  );
}

// --- Vues de la liste, du bloc d'une demande et du lien d'Aujourd'hui (pures, rendues par leurs tests ; les pages lisent la base et passent le rendu
// d'une fiche). Une lecture en échec (null) se dit toujours, jamais une liste vide ni un silence (docs/ux-equipe.md, « une valeur illisible s'écrit »).

// Page /remboursements : à valider, puis validées à faire dans Shopify, puis fiches d'essai (sans geste, les plus récentes seulement).
// `enAttente` (réunion du 21/12) : fiches à valider dont la cliente doit encore répondre, montrées à part, après le reste.
export function ListeRemboursements({ reelles, essais, fiche, enAttente = new Set() }: {
  reelles: FicheLue[] | null; essais: FicheLue[]; fiche: (f: FicheLue) => ReactNode; enAttente?: ReadonlySet<number>;
}) {
  const ouvertes = reelles?.filter((f) => f.etat === 'a_valider') ?? [];
  const aValider = ouvertes.filter((f) => !enAttente.has(f.id));
  const attendent = ouvertes.filter((f) => enAttente.has(f.id));
  const aFaire = reelles?.filter((f) => f.etat === 'a_faire_shopify') ?? [];
  return (
    <>
      {reelles === null ? <p className="message-etat etat-attention" role="status" data-remboursements-illisibles>{REMBOURSEMENT.illisible}</p> : (
        <>
          <section className="section" aria-labelledby="titre-a-valider" data-remboursements="a_valider">
            <h2 id="titre-a-valider" className="display-sm">{REMBOURSEMENT.titreListe}</h2>
            {aValider.length === 0 ? <p className="secondaire" data-vide>{REMBOURSEMENT.vide}</p> : <ul className="dm-messages">{aValider.map(fiche)}</ul>}
          </section>
          <section className="section" aria-labelledby="titre-a-faire" data-remboursements="a_faire_shopify">
            <h2 id="titre-a-faire" className="display-sm">{REMBOURSEMENT.titreAFaire}</h2>
            {aFaire.length === 0 ? <p className="secondaire" data-vide>{REMBOURSEMENT.videAFaire}</p> : <ul className="dm-messages">{aFaire.map(fiche)}</ul>}
          </section>
          {attendent.length > 0 && (
            <section className="section" aria-labelledby="titre-attente-cliente" data-remboursements="attente_cliente">
              <h2 id="titre-attente-cliente" className="display-sm">{REMBOURSEMENT.titreAttente}</h2>
              <p className="caption secondaire">{REMBOURSEMENT.aideAttente}</p>
              <ul className="dm-messages">{attendent.map(fiche)}</ul>
            </section>
          )}
        </>
      )}
      {essais.length > 0 && (
        <section className="section" aria-labelledby="titre-essais" data-remboursements="essais">
          <h2 id="titre-essais" className="display-sm">{REMBOURSEMENT.titreEssais}</h2>
          <p className="caption secondaire">{REMBOURSEMENT.aideEssais}</p>
          <ul className="dm-messages">{essais.map(fiche)}</ul>
        </section>
      )}
    </>
  );
}

// Bloc d'une demande : rien sans fiche ; une lecture en échec se dit ; lien vers la liste de toutes les fiches à valider.
export function BlocRemboursementsDemande({ fiches, retour, fiche }: { fiches: FicheLue[] | null; retour: string | null; fiche: (f: FicheLue) => ReactNode }) {
  if (fiches !== null && fiches.length === 0) return null;
  return (
    <section className="section" id="remboursements" aria-labelledby="titre-remboursements" data-remboursements-demande>
      <h2 id="titre-remboursements" className="display-sm">{REMBOURSEMENT.titreFiche}</h2>
      <MessageRetour code={retour} />
      {fiches === null
        ? <p className="message-etat etat-attention" role="status" data-remboursements-illisibles>{REMBOURSEMENT.illisible}</p>
        : <ul className="dm-messages">{fiches.map(fiche)}</ul>}
      <Link href="/remboursements" className="caption" data-lien-liste-remboursements>{REMBOURSEMENT.voirListe}</Link>
    </section>
  );
}

// Lien d'Aujourd'hui : `n` fiches réelles à valider (store/remboursements.ts nombreAValider) ; 0 : rien ; null (lecture en échec) : dit.
export function LienRemboursements({ n }: { n: number | null }) {
  if (n === 0) return null;
  if (n === null) return <p className="aj-journal etat-attention" role="status" data-lien="remboursements-illisibles">{REMBOURSEMENT.illisibleAujourdhui} <Link href="/remboursements">{REMBOURSEMENT.voirListe}</Link></p>;
  return <p className="aj-journal" data-lien="remboursements"><Link href="/remboursements">{REMBOURSEMENT.lienAujourdhui(n)}</Link></p>;
}
