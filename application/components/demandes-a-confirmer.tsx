// « Répondu, un geste reste à faire » (A-CONFIRMER-1225), en tête de « À confirmer » : une carte par demande, ce qu'il reste à faire en titre, ce que le service a déjà
// répondu, puis trois issues : répondre d'ici (avec une facture ou un document), dire que c'est fait, ouvrir la demande. Composant serveur ; l'envoi passe par la même
// action que la page d'une demande (relecture de la conversation avant tout départ) : aucun second chemin d'envoi.
import Link from 'next/link';
import { Suspense } from 'react';
import { Marqueur, SourceIndisponible } from '../lib/affichage.tsx';
import { aFaire } from '../lib/a-confirmer.ts';
import type { DemandeAConfirmer } from '../lib/a-confirmer.ts';
import { nomCourt, quand, sujetAffiche } from '../lib/demandes.ts';
import { valeurFil } from '../lib/demandes-base.ts';
import { TEXTE_PREREMPLI } from '../lib/libelles.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import type { NomsClients } from '../lib/noms-clients.ts';
import { A_CONFIRMER, DEMANDE } from '../lib/vocabulaire-equipe.ts';
import { repondre } from '../app/(app)/dossiers/[id]/commandes-envoi-manuel.ts';
import { regler } from '../app/(app)/notifications/commandes-notifications.ts';
import { BoutonAction, ChampReponse } from './conversation-client.tsx';
import { DocumentsCommande } from './documents-commande.tsx';
import { euros } from '../../core/remboursement.ts';
import { lireNomsDesDemandes } from './dossiers-nommes.tsx';
import { ChoixReponseType } from './choix-reponse-type.tsx';
import { REPONSE_DU_GESTE, gesteADire, reponsesProposees } from '../lib/reponses-gestes.ts';
import { RembourserIci } from '../app/(app)/dossiers/[id]/rembourser.tsx';

// Lu une fois pour la page : ce qui coupe l'envoi, les réponses types des gestes, l'action qui rembourse en une étape et la page Shopify d'une commande.
export interface EnvoiEquipe { ouvert: boolean; coupure: string | null; pro: boolean; modeles: ReadonlyMap<string, string>; textes: ReadonlyMap<number, string>; rembourser: (f: FormData) => Promise<void>; lienShopify: (commande: string) => string | null }

function Repondre({ d, envoi }: { d: DemandeAConfirmer; envoi: EnvoiEquipe }) {
  if (d.filId === null) return null;
  const raison = `ac-raison-${d.id}`;
  const geste = d.quoi === 'geste' ? gesteADire(d) : null;
  const types = reponsesProposees(envoi.modeles, d.commande);
  const pose = types.find((t) => geste !== null && t.code === REPONSE_DU_GESTE[geste]) ?? null;
  const facture = d.commande !== null && geste === 'facture';
  return (
    <details className="ac-repondre" data-repondre-ici={d.id}>
      <summary className={`bouton ${d.quoi === 'geste' ? 'bouton-principal' : 'bouton-secondaire'}`}>{A_CONFIRMER.repondre}</summary>
      <form action={repondre} className="formulaire dm-formulaire">
        <input type="hidden" name="dossier" value={d.id} />
        <input type="hidden" name="retour" value="a-confirmer" />
        <input type="hidden" name="fil" value={valeurFil(d.filId)} />
        {d.vu !== null && <input type="hidden" name="vu" value={d.vu} />}
        {d.vuFil !== null && <input type="hidden" name="vu_fil" value={d.vuFil} />}
        <ChoixReponseType champ={`ac-texte-${d.id}`} modeles={types} defaut={pose?.code ?? null} libre={TEXTE_PREREMPLI} etiquette={A_CONFIRMER.reponseTypeChoix} vide={A_CONFIRMER.reponseLibre} />
        {/* Même brouillon gardé que sur la page de la demande : un envoi refusé y mène, avec le texte écrit ici. */}
        <ChampReponse cle={`reponse-demande-${d.id}`} id={`ac-texte-${d.id}`} nom="texte" etiquette={DEMANDE.champ} defaut={(d.rembourse === null ? undefined : envoi.textes.get(d.id)) ?? pose?.texte ?? TEXTE_PREREMPLI} max={5000} decrit={`ac-aide-${d.id}`} />
        <DocumentsCommande dossierId={d.id} commandes={d.commande === null ? [] : [d.commande]} tvaLue={null} ouvert={facture} dejaCoches={facture ? ['facture'] : []} pro={envoi.pro} />
        <p id={`ac-aide-${d.id}`} className="caption secondaire marge-nulle">{A_CONFIRMER.aideRepondre}</p>
        <BoutonAction className="bouton bouton-principal" disabled={!envoi.ouvert} decrit={envoi.coupure === null ? undefined : raison} attributs={{ 'data-envoyer-ici': String(d.id) }}>{A_CONFIRMER.envoyer}</BoutonAction>
        {envoi.coupure !== null && <p id={raison} className="dm-raison marge-nulle">{envoi.coupure}</p>}
      </form>
    </details>
  );
}

function Carte({ d, noms, envoi, maintenant }: { d: DemandeAConfirmer; noms?: NomsClients; envoi: EnvoiEquipe; maintenant: Date }) {
  const lu = d.client === null || noms == null ? undefined : noms[d.client];
  const nom = noms === undefined ? null : nomCourt(lu?.nom) ?? nomAffiche(noms, d.client, 'equipe');
  const titre = `ac-titre-${d.id}`;
  // Renvoi, adresse, annulation : le geste se fait dans Shopify.
  const shopify = d.commande !== null && d.gestes.some((g) => g === 'renvoi' || g === 'modification_adresse' || g === 'annulation') ? envoi.lienShopify(d.commande) : null;
  return (
    <li>
      <article className="carte dm-fiche" aria-labelledby={titre} data-a-confirmer={d.id} data-quoi={d.quoi}>
        <div className="dm-entete-gestes">
          <h3 id={titre} className="display-sm marge-nulle">{nom ?? <span className="squelette dm-squelette-nom" aria-label={A_CONFIRMER.nomEnCours} />}{d.commande !== null && <strong className="dm-ligne-commande">{d.commande}</strong>}</h3>
          <Marqueur famille="etat-ombre">{sujetAffiche(d.sujet)}</Marqueur>
        </div>
        <p className="marge-nulle" data-a-faire><span className="fort">{A_CONFIRMER.aFaire}</span> {d.rembourse === null ? aFaire(d) : A_CONFIRMER.dejaRembourse(d.rembourse.centimes === null ? null : euros(d.rembourse.centimes), quand(d.rembourse.le, maintenant))}</p>
        {d.question !== null && <p className="marge-nulle" data-question><span className="secondaire">{A_CONFIRMER.elleEcrit}</span> « {d.question} »</p>}
        {d.pieces.length > 0 && <p className="marge-nulle" data-pieces-avis><span className="secondaire">{A_CONFIRMER.pieces}</span> {d.pieces.map((p) => p.texte.replace(/\.$/, '')).join(' ; ')}.</p>}
        {d.reponse !== null && (
          <p className="marge-nulle secondaire" data-reponse-service>
            {A_CONFIRMER.aRepondu(quand(d.reponse.le, maintenant))} {d.reponse.texte !== null ? `« ${d.reponse.texte} »` : d.reponse.type !== null ? A_CONFIRMER.reponseType(d.reponse.type) : ''}
          </p>
        )}
        <div className="ac-gestes">
          {d.quoi === 'geste' && <Repondre d={d} envoi={envoi} />}
          {d.gestes.includes('remboursement') && d.commande !== null && (
            <details className="ac-repondre" data-rembourser-ici={d.id}>
              <summary className="bouton bouton-secondaire">{A_CONFIRMER.rembourser}</summary>
              <RembourserIci dossierId={d.id} commande={d.commande} direct={{ action: envoi.rembourser, retour: '/remboursements', reponse: d.filId === null || !envoi.textes.has(d.id) ? null : { fil: valeurFil(d.filId), vu: d.vu, vuFil: d.vuFil, texte: envoi.textes.get(d.id)! } }} />
            </details>
          )}
          {d.quoi === 'futurlog'
            ? <Link href={`/dossiers/${d.id}#futurlog`} className="bouton bouton-principal" data-repondre-futurlog={d.id}>{d.preuve === null ? A_CONFIRMER.repondreFuturlog : A_CONFIRMER.envoyerPreuves}</Link>
            : d.gestes.includes('ticket_transporteur')
              ? <Link href={`/dossiers/${d.id}#futurlog`} className="bouton bouton-secondaire" data-reclamation={d.id}>{A_CONFIRMER.reclamation}</Link>
              : <Link href={`/dossiers/${d.id}`} className="bouton bouton-secondaire">{A_CONFIRMER.ouvrir}</Link>}
          {shopify !== null && <a href={shopify} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-lien-shopify>{A_CONFIRMER.shopify}</a>}
          <form action={regler} className="form-ligne">
            <input type="hidden" name="dossier" value={d.id} />
            <input type="hidden" name="retour" value="/remboursements" />
            <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-geste-fait': String(d.id) }}>{A_CONFIRMER.fait}</BoutonAction>
          </form>
          {d.quoi === 'futurlog' && <Repondre d={d} envoi={envoi} />}
        </div>
      </article>
    </li>
  );
}

const Cartes = ({ demandes, ...p }: { demandes: readonly DemandeAConfirmer[]; noms?: NomsClients; envoi: EnvoiEquipe; maintenant: Date }) =>
  <ul className="dm-messages" data-demandes-a-confirmer>{demandes.map((d) => <Carte key={d.id} d={d} {...p} />)}</ul>;

async function CartesNommees(p: { demandes: readonly DemandeAConfirmer[]; envoi: EnvoiEquipe; maintenant: Date }) {
  const { noms, panne } = await lireNomsDesDemandes(p.demandes, new Map());
  return <>{panne !== null && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}<Cartes {...p} noms={noms} /></>;
}

export function DemandesAConfirmer({ demandes, envoi, maintenant }: { demandes: readonly DemandeAConfirmer[] | null; envoi: EnvoiEquipe; maintenant: Date }) {
  if (demandes !== null && demandes.length === 0) return null;
  return (
    <section className="section" aria-labelledby="titre-geste-reste">
      <h2 id="titre-geste-reste" className="display-sm">{A_CONFIRMER.titre}{demandes !== null && ` (${demandes.length})`}</h2>
      {demandes === null
        ? <p className="message-etat etat-attention" role="status">{A_CONFIRMER.illisible}</p>
        : (
          <>
            <p className="secondaire marge-nulle">{A_CONFIRMER.intro}</p>
            <Suspense fallback={<Cartes demandes={demandes} envoi={envoi} maintenant={maintenant} />}><CartesNommees demandes={demandes} envoi={envoi} maintenant={maintenant} /></Suspense>
          </>
        )}
    </section>
  );
}

// Lien d'Aujourd'hui, même règle que ses voisins (components/fiche-geste.tsx LienGestes) : 0, rien ; null (lecture en échec), dit.
export function LienDemandesAConfirmer({ n }: { n: number | null }) {
  if (n === 0) return null;
  if (n === null) return <p className="aj-journal etat-attention" role="status" data-lien="a-confirmer-illisible">{A_CONFIRMER.illisible}</p>;
  return <p className="aj-journal" data-lien="a-confirmer"><Link href="/remboursements">{A_CONFIRMER.lienAujourdhui(n)}</Link></p>;
}
