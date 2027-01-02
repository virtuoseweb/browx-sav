// « Répondu, un geste reste à faire » (A-CONFIRMER-1225, CARTE-LISIBLE-1225), en tête de « À confirmer » : les cartes rangées par type de décision, l'attente la plus longue d'abord.
// Une carte se lit de haut en bas : la décision en titre, qui et depuis quand, les faits connus, ce que disent la cliente et Futurlog, ce qui a été promis, puis les actions, une seule
// en vert (lib/carte-a-confirmer.ts decider donne ensemble la phrase et le bouton). Composant serveur ; l'envoi passe par la même action que la page d'une demande (relecture de la
// conversation avant tout départ) : aucun second chemin d'envoi.
import Link from 'next/link';
import { Fragment, Suspense } from 'react';
import type { ReactNode } from 'react';
import { SourceIndisponible } from '../lib/affichage.tsx';
import type { DemandeAConfirmer } from '../lib/a-confirmer.ts';
import { decider, extrait, parGroupe, promesse } from '../lib/carte-a-confirmer.ts';
import type { Decision, Extrait, Principal } from '../lib/carte-a-confirmer.ts';
import { ilYa, nomCourt, quand } from '../lib/demandes.ts';
import { insecables } from '../lib/typographie.ts';
import { Etiquettes } from './etiquettes.tsx';
import { valeurFil } from '../lib/demandes-base.ts';
import { TEXTE_PREREMPLI } from '../lib/libelles.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import type { NomsClients } from '../lib/noms-clients.ts';
import { A_CONFIRMER, DEMANDE } from '../lib/vocabulaire-equipe.ts';
import { repondre } from '../app/(app)/dossiers/[id]/commandes-envoi-manuel.ts';
import { regler } from '../app/(app)/notifications/commandes-notifications.ts';
import { BoutonAction, ChampReponse } from './conversation-client.tsx';
import { DocumentsCommande } from './documents-commande.tsx';
import type { DocumentPropose } from './documents-commande.tsx';
import { euros } from '../../core/remboursement.ts';
import { lireNomsDesDemandes } from './dossiers-nommes.tsx';
import { ChoixReponseType } from './choix-reponse-type.tsx';
import { REPONSE_DU_GESTE, gesteADire, reponsesProposees } from '../lib/reponses-gestes.ts';
import { RembourserIci } from '../app/(app)/dossiers/[id]/rembourser.tsx';

// Lu une fois pour la page : ce qui coupe l'envoi, les réponses types des gestes, l'action qui rembourse en une étape et la page Shopify d'une commande.
export interface EnvoiEquipe { ouvert: boolean; coupure: string | null; pro: boolean; documentsEquipe: readonly DocumentPropose[] | null; modeles: ReadonlyMap<string, string>; textes: ReadonlyMap<number, string>; rembourser: (f: FormData) => Promise<void>; lienShopify: (commande: string) => string | null }

const teinte = (principal: boolean): string => (principal ? 'bouton-principal' : 'bouton-secondaire');

function Repondre({ d, envoi, principal }: { d: DemandeAConfirmer; envoi: EnvoiEquipe; principal: boolean }) {
  if (d.filId === null) return null;
  const raison = `ac-raison-${d.id}`;
  const geste = d.quoi === 'geste' ? gesteADire(d) : null;
  const types = reponsesProposees(envoi.modeles, d.commande);
  const pose = types.find((t) => geste !== null && t.code === REPONSE_DU_GESTE[geste]) ?? null;
  const facture = d.commande !== null && geste === 'facture' && d.autreCliente !== true;
  return (
    <details className="ac-repondre" data-repondre-ici={d.id}>
      <summary className={`bouton ${teinte(principal)}`}>{A_CONFIRMER.repondre}</summary>
      <form action={repondre} className="formulaire dm-formulaire">
        <input type="hidden" name="dossier" value={d.id} />
        <input type="hidden" name="retour" value="a-confirmer" />
        <input type="hidden" name="fil" value={valeurFil(d.filId)} />
        {d.vu !== null && <input type="hidden" name="vu" value={d.vu} />}
        {d.vuFil !== null && <input type="hidden" name="vu_fil" value={d.vuFil} />}
        <ChoixReponseType champ={`ac-texte-${d.id}`} modeles={types} defaut={pose?.code ?? null} libre={TEXTE_PREREMPLI} etiquette={A_CONFIRMER.reponseTypeChoix} vide={A_CONFIRMER.reponseLibre} />
        {/* Même brouillon gardé que sur la page de la demande : un envoi refusé y mène, avec le texte écrit ici. */}
        <ChampReponse cle={`reponse-demande-${d.id}`} id={`ac-texte-${d.id}`} nom="texte" etiquette={DEMANDE.champ} defaut={(d.rembourse === null ? undefined : envoi.textes.get(d.id)) ?? pose?.texte ?? TEXTE_PREREMPLI} max={5000} decrit={`ac-aide-${d.id}`} />
        <DocumentsCommande documentsEquipe={envoi.documentsEquipe} dossierId={d.id} commandes={d.commande === null ? [] : [d.commande]} tvaLue={null} ouvert={facture} dejaCoches={facture ? ['facture'] : []} pro={envoi.pro} />
        <p id={`ac-aide-${d.id}`} className="caption secondaire marge-nulle">{A_CONFIRMER.aideRepondre}</p>
        <BoutonAction className="bouton bouton-principal" disabled={!envoi.ouvert} decrit={envoi.coupure === null ? undefined : raison} attributs={{ 'data-envoyer-ici': String(d.id) }}>{A_CONFIRMER.envoyer}</BoutonAction>
        {envoi.coupure !== null && <p id={raison} className="dm-raison marge-nulle">{envoi.coupure}</p>}
      </form>
    </details>
  );
}

// Un texte cité, court ; le reste se déplie. Texte d'une cliente, de Futurlog ou d'une réponse : jamais lu comme vocabulaire de l'application (`data-texte-cliente`).
function Cite({ e }: { e: Extrait }) {
  return (
    <div className="ac-extrait">
      <p data-texte-cliente="">{insecables(`« ${e.court} »`)}</p>
      {e.entier !== null && (
        <details className="ac-entier">
          <summary><span className="ac-ferme">{A_CONFIRMER.lireEntier}</span><span className="ac-ouvert">{A_CONFIRMER.reduire}</span></summary>
          <p data-texte-cliente="">{insecables(`« ${e.entier} »`)}</p>
        </details>
      )}
    </div>
  );
}

function Parole({ qui, detail, children, attributs = {} }: { qui: string; detail: string | null; children: ReactNode; attributs?: Record<`data-${string}`, string> }) {
  return (
    <div className="ac-parole" {...attributs}>
      <dt><span className="fort">{qui}</span>{detail !== null && <span className="caption secondaire">{detail}</span>}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Renvoi, adresse, annulation : le geste se fait dans Shopify.
const lienDuGeste = (d: DemandeAConfirmer, envoi: EnvoiEquipe): string | null =>
  d.commande !== null && d.gestes.some((g) => g === 'renvoi' || g === 'modification_adresse' || g === 'annulation') ? envoi.lienShopify(d.commande) : null;

const decisionDe = (d: DemandeAConfirmer, envoi: EnvoiEquipe): Decision =>
  decider({ ...d, rembourse: d.rembourse !== null, montantRembourse: d.rembourse?.centimes == null ? null : euros(d.rembourse.centimes), lienShopify: lienDuGeste(d, envoi) !== null });

function Actions({ d, envoi, principal }: { d: DemandeAConfirmer; envoi: EnvoiEquipe; principal: Principal }) {
  const shopify = lienDuGeste(d, envoi);
  const actions: Record<Principal, ReactNode> = {
    repondre: d.filId === null ? null : <Repondre d={d} envoi={envoi} principal={principal === 'repondre'} />,
    rembourser: !d.gestes.includes('remboursement') || d.commande === null ? null : (
      <details className="ac-repondre" data-rembourser-ici={d.id}>
        <summary className={`bouton ${teinte(principal === 'rembourser')}`}>{A_CONFIRMER.rembourser}</summary>
        <RembourserIci dossierId={d.id} commande={d.commande} direct={{ action: envoi.rembourser, retour: '/remboursements', reponse: d.filId === null || !envoi.textes.has(d.id) ? null : { fil: valeurFil(d.filId), vu: d.vu, vuFil: d.vuFil, texte: envoi.textes.get(d.id)! } }} />
      </details>
    ),
    futurlog: d.futurlog === null || d.mailFuturlog ? null
      : <Link href={`/dossiers/${d.id}#futurlog`} className={`bouton ${teinte(principal === 'futurlog')}`} data-repondre-futurlog={d.id}>{d.preuve === null ? A_CONFIRMER.repondreFuturlog : A_CONFIRMER.envoyerPreuves}</Link>,
    reclamation: (d.futurlog !== null && !d.mailFuturlog) || !d.gestes.includes('ticket_transporteur') ? null
      : <Link href={`/dossiers/${d.id}#futurlog`} className={`bouton ${teinte(principal === 'reclamation')}`} data-reclamation={d.id}>{A_CONFIRMER.reclamation}</Link>,
    shopify: shopify === null ? null : <a href={shopify} target="_blank" rel="noopener noreferrer" className={`bouton ${teinte(principal === 'shopify')}`} data-lien-shopify>{A_CONFIRMER.shopify}</a>,
    ouvrir: <Link href={`/dossiers/${d.id}`} className={principal === 'ouvrir' ? 'bouton bouton-principal' : 'ac-ouvrir'} data-ouvrir={d.id}>{A_CONFIRMER.ouvrir}</Link>,
  };
  const autres = (['repondre', 'rembourser', 'shopify', 'futurlog', 'reclamation'] as const).filter((a) => a !== principal);
  return (
    <div className="ac-gestes">
      {actions[principal]}
      {autres.map((a) => <Fragment key={a}>{actions[a]}</Fragment>)}
      <form action={regler} className="form-ligne">
        <input type="hidden" name="dossier" value={d.id} />
        <input type="hidden" name="retour" value="/remboursements" />
        <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-geste-fait': String(d.id) }}>{A_CONFIRMER.fait}</BoutonAction>
      </form>
      {principal !== 'ouvrir' && actions.ouvrir}
    </div>
  );
}

function Carte({ d, noms, envoi, maintenant }: { d: DemandeAConfirmer; noms?: NomsClients; envoi: EnvoiEquipe; maintenant: Date }) {
  const lu = d.client === null || noms == null ? undefined : noms[d.client];
  const nom = noms === undefined ? null : nomCourt(lu?.nom) ?? nomAffiche(noms, d.client, 'equipe');
  const titre = `ac-titre-${d.id}`;
  const { phrase, principal } = decisionDe(d, envoi);
  const dit = d.reponse === null || d.reponse.texte === null ? null : promesse(d.reponse.texte);
  const paroles = d.question !== null || d.pieces.length > 0 || d.reponse !== null || (d.futurlog !== null && d.futurlog.texte !== null);
  return (
    <li>
      <article className="carte ac-carte" aria-labelledby={titre} data-a-confirmer={d.id} data-quoi={d.quoi} data-principal={principal}>
        <div className="ac-tete">
          <h4 id={titre} className="display-sm marge-nulle" data-a-faire>{insecables(phrase)}</h4>
          <p className="ac-qui marge-nulle">
            <span className="fort">{nom ?? <span className="squelette dm-squelette-nom" aria-label={A_CONFIRMER.nomEnCours} />}</span>
            {d.commande !== null && <strong className="ac-commande">{d.commande}</strong>}
            <span className="secondaire" data-attente>{A_CONFIRMER.depuis[d.depuisQuoi](ilYa(d.depuis, maintenant))}</span>
            <Etiquettes cles={d.etiquettes} />
          </p>
        </div>
        {d.faits.length > 0 && (
          // Un titre de produit (« Fil à épiler ») n'est pas le vocabulaire de l'application non plus : même marque que les textes cités.
          <ul className="ac-faits" aria-label={A_CONFIRMER.titreFaits}>
            {d.faits.map((f) => <li key={`${f.cle}-${f.texte}`} data-fait={f.cle} className={f.alerte === true ? 'etat-attention' : undefined}>{f.cle === 'produits' ? <span data-texte-cliente="">{f.texte}</span> : f.texte}</li>)}
          </ul>
        )}
        {paroles && (
          <dl className="ac-paroles">
            {d.question !== null && <Parole qui={A_CONFIRMER.cliente} detail={d.ecritLe === null ? null : quand(d.ecritLe, maintenant)} attributs={{ 'data-question': '' }}><Cite e={extrait(d.question)} /></Parole>}
            {d.pieces.length > 0 && (
              <Parole qui={A_CONFIRMER.pieces} detail={null} attributs={{ 'data-pieces-avis': '' }}>
                <ul className="ac-faits">{d.pieces.map((p, i) => <li key={i} className={p.ton === 'attention' ? 'etat-attention' : undefined}>{insecables(p.texte)}</li>)}</ul>
              </Parole>
            )}
            {d.futurlog !== null && d.futurlog.texte !== null && (
              <Parole qui={A_CONFIRMER.futurlog} attributs={{ 'data-futurlog-dit': '' }}
                detail={d.ticket !== null ? A_CONFIRMER.futurlogNumero(d.ticket, d.futurlog.le === null ? null : quand(d.futurlog.le, maintenant)) : d.futurlog.le === null ? null : quand(d.futurlog.le, maintenant)}>
                <Cite e={extrait(d.futurlog.texte)} />
              </Parole>
            )}
            {d.reponse !== null && (
              <Parole qui={dit?.promis === true ? A_CONFIRMER.promis : A_CONFIRMER.repondu} detail={quand(d.reponse.le, maintenant)} attributs={{ 'data-reponse-service': '' }}>
                {dit !== null ? <Cite e={dit} /> : d.reponse.type !== null ? <p>{insecables(A_CONFIRMER.reponseType(d.reponse.type))}</p> : null}
              </Parole>
            )}
          </dl>
        )}
        <Actions d={d} envoi={envoi} principal={principal} />
      </article>
    </li>
  );
}

function Cartes({ demandes, ...p }: { demandes: readonly DemandeAConfirmer[]; noms?: NomsClients; envoi: EnvoiEquipe; maintenant: Date }) {
  const groupes = parGroupe(demandes, (d) => decisionDe(d, p.envoi).groupe);
  return (
    <div className="ac-groupes" data-demandes-a-confirmer>
      {groupes.length > 1 && (
        <nav className="onglets" aria-label={A_CONFIRMER.allerA}>
          {groupes.map((g) => <a key={g.groupe} href={`#ac-${g.groupe}`} className="onglet ac-saut">{A_CONFIRMER.groupes[g.groupe]} <span className="onglet-compte">{g.demandes.length}</span></a>)}
        </nav>
      )}
      {groupes.map((g) => (
        <section key={g.groupe} className="ac-groupe" id={`ac-${g.groupe}`} aria-labelledby={`ac-titre-${g.groupe}`} data-groupe-decision={g.groupe}>
          <h3 id={`ac-titre-${g.groupe}`} className="body-md-strong marge-nulle">{A_CONFIRMER.groupes[g.groupe]} <span className="secondaire">({g.demandes.length})</span></h3>
          <ul className="ac-liste">{g.demandes.map((d) => <Carte key={d.id} d={d} {...p} />)}</ul>
        </section>
      ))}
    </div>
  );
}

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
