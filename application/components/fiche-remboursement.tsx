// Fiche de feu vert du remboursement (H9, tranche 5 ; store/remboursements.ts, core/remboursement.ts). Composant pur, rendu par ses tests sans la page :
// la page (liste /remboursements ou page d'une demande) lit les fiches et passe les actions (app/(app)/remboursements/commandes-remboursement.ts).
// La fiche dit pourquoi, pour quelle commande, quel montant et d'après quelle règle. Deux gestes sur une fiche à valider : « Je valide ce remboursement »
// (case de confirmation) et « Je refuse » (motif). Validée, elle donne la marche à suivre dans Shopify puis « Je l'ai fait dans Shopify ». Aucun bouton ne
// rembourse : rien ne part vers Shopify depuis l'application. Une fiche d'essai se lit sans aucun geste.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { REMBOURSEMENT } from '../lib/vocabulaire-equipe.ts';
import { BoutonAction } from './conversation-client.tsx';
import { euros, MOTIF_REFUS_MAX, MOTIF_REFUS_MIN } from '../../core/remboursement.ts';
import type { EtatFiche } from '../../core/remboursement.ts';
import type { FicheLue } from '../../store/remboursements.ts';

type Action = (donnees: FormData) => void | Promise<void>;
export interface ActionsRemboursement { valider: Action; refuser: Action; faite: Action }

const FAMILLE: Record<EtatFiche, Famille> = { a_valider: 'etat-attention', a_faire_shopify: 'etat-attention', faite: 'etat-envoi', refusee: 'etat-ombre' };

// Retours de `?remboursement=` : liste fermée ; un code inconnu dit seulement que le geste n'a pas abouti.
export const retourRemboursement = (code: string | null): { texte: string; erreur: boolean } | null =>
  code === null || code === '' ? null : Object.hasOwn(REMBOURSEMENT.retours, code) ? REMBOURSEMENT.retours[code as keyof typeof REMBOURSEMENT.retours] : REMBOURSEMENT.retourInconnu;

export function MessageRetour({ code }: { code: string | null }) {
  const r = retourRemboursement(code);
  if (r === null) return null;
  return <p className={`message-etat ${r.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-retour-remboursement={code !== null && Object.hasOwn(REMBOURSEMENT.retours, code) ? code : 'inconnu'}>{r.texte}</p>;
}

export interface PropsFicheRemboursement {
  f: FicheLue;
  lienShopify: string | null; // adresse de la commande dans l'administration Shopify (lib/business.ts adresseShopify), null sans boutique
  retour: string; // chemin où revenir après un geste (liste fermée côté serveur)
  quand: (d: Date) => string;
  actions: ActionsRemboursement;
  lienDemande?: boolean; // liste : lien vers la demande
}

export function FicheRemboursement({ f, lienShopify, retour, quand, actions, lienDemande = false }: PropsFicheRemboursement) {
  const regle = REMBOURSEMENT.regles[f.regle];
  const montant = f.montantProposeCentimes === null ? null : euros(f.montantProposeCentimes);
  const idTitre = `titre-remboursement-${f.id}`;
  return (
    <article className="carte" aria-labelledby={idTitre} data-fiche-remboursement={f.id} data-etat={f.etat} data-essai={f.simulee ? '' : undefined}>
      <h3 id={idTitre} className="dm-etiquette">
        {REMBOURSEMENT.titreFiche} · <span className="code">{REMBOURSEMENT.commande(f.commande)}</span>
      </h3>
      <Marqueur famille={f.simulee ? 'etat-ombre' : FAMILLE[f.etat]}>{f.simulee ? REMBOURSEMENT.essai : REMBOURSEMENT.etat[f.etat]}</Marqueur>
      <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSEMENT.pourquoi} : </span>{regle.pourquoi}</p>
      <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSEMENT.calcul} : </span>{regle.calcul}</p>
      <p className="marge-nulle" data-montant={f.montantProposeCentimes ?? ''}><span className="dm-etiquette">{REMBOURSEMENT.montant} : </span>{montant ?? (f.simulee ? REMBOURSEMENT.montantEssai : REMBOURSEMENT.montantAFixer)}</p>
      <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSEMENT.dejaRembourse} : </span>{f.dejaRembourseCentimes === null ? REMBOURSEMENT.inconnu : euros(f.dejaRembourseCentimes)}</p>
      {f.manques.length > 0 && (
        <p className="caption secondaire marge-nulle" data-manques>{REMBOURSEMENT.manques} {f.manques.map((m) => REMBOURSEMENT.manque[m]).join(', ')}.</p>
      )}
      <p className="caption secondaire marge-nulle">{REMBOURSEMENT.source}</p>
      {lienDemande && <Link href={`/dossiers/${f.dossierId}`} className="caption">{REMBOURSEMENT.voirDemande}</Link>}
      {f.simulee ? <p className="caption secondaire marge-nulle">{REMBOURSEMENT.aideEssais}</p> : <Gestes f={f} lienShopify={lienShopify} retour={retour} quand={quand} actions={actions} montant={montant} />}
    </article>
  );
}

function Gestes({ f, lienShopify, retour, quand, actions, montant }: Omit<PropsFicheRemboursement, 'lienDemande'> & { montant: string | null }) {
  const cache = (
    <>
      <input type="hidden" name="id" value={f.id} />
      <input type="hidden" name="retour" value={retour} />
    </>
  );
  if (f.etat === 'a_valider') {
    const idMotif = `motif-remboursement-${f.id}`;
    return (
      <>
        <form action={actions.valider} className="formulaire" data-geste="valider">
          {cache}
          <label className="dm-fiche-case">
            <input type="checkbox" name="confirme" value="oui" required />
            <span>{REMBOURSEMENT.confirme}</span>
          </label>
          <BoutonAction className="bouton bouton-principal" attributs={{ 'data-valider-remboursement': String(f.id) }}>{REMBOURSEMENT.valider}</BoutonAction>
          <p className="caption secondaire marge-nulle">{REMBOURSEMENT.rienNePart}</p>
        </form>
        <form action={actions.refuser} className="formulaire" data-geste="refuser">
          {cache}
          <label className="champ-etiquete" htmlFor={idMotif}>
            <span className="dm-etiquette">{REMBOURSEMENT.motif}</span>
          </label>
          <textarea id={idMotif} name="motif" className="champ zone" rows={3} minLength={MOTIF_REFUS_MIN} maxLength={MOTIF_REFUS_MAX} required aria-describedby={`${idMotif}-aide`} />
          <p id={`${idMotif}-aide`} className="caption secondaire marge-nulle">{REMBOURSEMENT.motifAide}</p>
          <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-refuser-remboursement': String(f.id) }}>{REMBOURSEMENT.refuser}</BoutonAction>
        </form>
      </>
    );
  }
  if (f.etat === 'a_faire_shopify') {
    return (
      <>
        <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar ?? '', quand(f.valideeLe!))}</p>
        <section aria-label={REMBOURSEMENT.marche}>
          <p className="dm-etiquette marge-nulle">{REMBOURSEMENT.marche}</p>
          <ol data-marche-a-suivre>{REMBOURSEMENT.etapes(montant).map((e) => <li key={e}>{e}</li>)}</ol>
          {lienShopify === null
            ? <p className="caption secondaire marge-nulle">{REMBOURSEMENT.sansLien}</p>
            : <a href={lienShopify} target="_blank" rel="noopener noreferrer" data-lien-shopify>{REMBOURSEMENT.ouvrirShopify}</a>}
        </section>
        <form action={actions.faite} className="formulaire" data-geste="faite">
          {cache}
          <BoutonAction className="bouton bouton-principal" attributs={{ 'data-remboursement-fait': String(f.id) }}>{REMBOURSEMENT.fait}</BoutonAction>
        </form>
      </>
    );
  }
  if (f.etat === 'faite') {
    return (
      <>
        <p className="marge-nulle">{REMBOURSEMENT.validee(f.valideePar ?? '', quand(f.valideeLe!))}</p>
        <p className="marge-nulle">{REMBOURSEMENT.faite(f.faitePar ?? '', quand(f.faiteLe!))}</p>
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
export function ListeRemboursements({ reelles, essais, fiche }: { reelles: FicheLue[] | null; essais: FicheLue[]; fiche: (f: FicheLue) => ReactNode }) {
  const aValider = reelles?.filter((f) => f.etat === 'a_valider') ?? [];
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
