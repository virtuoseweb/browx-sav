// Tableau des dossiers avec le nom de la cliente (lot L13) : rendu d'abord avec les empreintes, puis avec les noms dès que Shopify a répondu
// (lecture bornée, lib/noms-clients.ts). Un Shopify lent ou en panne ne retarde pas la page et ne la fait pas échouer.
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { etiquetteSujet } from '../lib/perimetre.ts';
import { Suspense } from 'react';
import type { ComponentProps } from 'react';
import { nomsDesDossiers } from '../lib/noms-clients.ts';
import { TableDossiers } from './crm.tsx';
import Link from 'next/link';
import { SourceIndisponible } from '../lib/affichage.tsx';
import { MarqueurEtat, MarqueurFuturlog, MarqueurNonLu, MarqueurService, MarqueurUrgente } from './marqueur-etat.tsx';
import { attendLEquipe } from '../lib/demandes-etat.ts';
import { SujetDeLigne } from './etiquettes.tsx';
import type { EtiquettesLues } from './etiquettes.tsx';
import { dateAffichee, nomCourt, sujetAffiche, titreDate, traitementDemande } from '../lib/demandes.ts';
import type { LigneDemande, TraitementLu } from '../lib/demandes-base.ts';
import { sujetAffine } from '../lib/vocabulaire-categories.ts';
import { numerosAffiches } from '../lib/repere-demande.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import { nomsDesCitations, regrouper } from '../lib/noms-clients.ts';
import type { NomsClients } from '../lib/noms-clients.ts';
import { DEMANDES } from '../lib/vocabulaire-equipe.ts';
import { LignesSimulees } from './demandes-simulees.tsx';
import { LignesSuivi } from './suivi-liste.tsx';
import type { LigneSuivi } from '../lib/suivi-base.ts';
import { AttentesConversation } from './attentes-conversation.tsx';
import type { DossierEnAttente } from '../../store/attentes.ts';
import type { LigneSimulee } from '../lib/simule-base.ts';

type Props = Omit<ComponentProps<typeof TableDossiers>, 'noms'>;

async function Nomme(props: Props) {
  const noms = await nomsDesDossiers(props.dossiers).catch(() => null);
  return <TableDossiers {...props} noms={noms} />;
}

export function TableDossiersNommes(props: Props) {
  return <Suspense fallback={<TableDossiers {...props} />}><Nomme {...props} /></Suspense>;
}

// --- Lot U4 : la liste des Demandes de l'équipe (docs/ux-equipe.md §3.2) ---
// Une ligne par demande : nom court de la cliente, sujet, dernier message lu (lib/demandes-base.ts recuLeEnBase), état en mots (lib/demandes.ts etatEnMots, le même que sa page) ; la ligne entière est le lien (cible de 48 px, une carte au
// téléphone). Le nom suit la même lecture que le tableau ci-dessus (lireNomsClients, une requête pour la page) : rendu d'abord sans nom (un
// squelette), puis avec. Jamais l'empreinte : sans nom vérifié, « Nom indisponible » ou « Cliente sans compte Shopify » (lib/nom-affiche.ts).

// Couleurs des états : une seule table, lib/demandes-etat.ts (réunion du 17/12), ré-exportée pour les anciens appelants.
export { FAMILLE_GROUPE } from '../lib/demandes-etat.ts';

// Dans « Traitées par le service » : ce que le service a fait ou aurait fait, puis ce que l'équipe a fait (lib/traitement-service.ts).
export function LigneTraitement({ t, maintenant }: { t: TraitementLu | undefined; maintenant: Date }) {
  if (t === undefined) return null;
  const m = traitementDemande(t, maintenant);
  if (m.service === null && m.equipe === null) return null;
  return (
    <span className="dm-ligne-traitement" data-traitement>
      {m.service !== null && <span className="dm-traitement-service">{m.service}</span>}
      {m.equipe !== null && <span className="dm-traitement-equipe secondaire">{m.equipe}</span>}
    </span>
  );
}

function nomDeLigne(noms: NomsClients | undefined, l: LigneDemande): string | null {
  if (noms === undefined) return null; // lecture en cours
  const lu = l.client === null || noms === null ? undefined : noms[l.client];
  return nomCourt(lu?.nom) ?? nomAffiche(noms, l.client, 'equipe');
}

function Lignes({ lignes, noms, maintenant, legende = DEMANDES.legende, traitements, cites, etiquettes }: { etiquettes?: EtiquettesLues; lignes: LigneDemande[]; noms?: NomsClients; maintenant: Date; legende?: string; traitements?: ReadonlyMap<number, TraitementLu>; cites?: Map<number, string[]> }) {
  // UI-1219 : quand toutes les lignes ont le même état (une vue « À vous de répondre », « Réglées »…), l'onglet le dit déjà : le marqueur répété
  // sur chaque ligne n'apporte rien et n'est pas affiché (le marqueur Futurlog, propre à la ligne, reste).
  const uniforme = lignes.length > 1 && lignes.every((l) => l.groupe === lignes[0]!.groupe && l.prise === lignes[0]!.prise);
  return (
    <ul className="dm-lignes" aria-label={legende}>
      {lignes.map((l) => {
        const nom = nomDeLigne(noms, l);
        // Réunion du 21/12 : le n° de commande en gras à côté du nom (l'équipe cherche par n° de commande).
        const commande = numerosAffiches([l.commande, ...(cites?.get(l.id) ?? [])], 1)[0] ?? null;
        return (
          <li key={l.id} className="dm-ligne" data-demande={l.id} data-groupe-demande={l.groupe}>
            <Link href={`/dossiers/${l.id}`}>
              <span className="dm-ligne-nom">{nom ?? <span className="squelette dm-squelette-nom" aria-label={DEMANDES.nomEnCours} />}{commande !== null && <strong className="dm-ligne-commande" data-ligne-commande>{commande}</strong>}</span>
              <span className="dm-ligne-sujet"><SujetDeLigne lues={etiquettes} id={l.id} sujet={l.sujet} libelle={sujetAffine(sujetAffiche(l.sujet), l.sousCategorie)} /><EtiquettePerimetre perimetre={etiquetteSujet(l.sujet)} /></span>
              <time className="dm-ligne-quand" dateTime={(l.repondueLe ?? l.recuLe).toISOString()} title={titreDate(l.recuSource, l.repondueLe ?? null)} data-date-source={l.repondueLe ? 'reponse' : l.recuSource}>{dateAffichee(l.recuLe, l.recuSource, maintenant, l.repondueLe ?? null)}</time>
              <span className="dm-ligne-etat">{l.urgente === true && attendLEquipe(l.groupe) && <MarqueurUrgente />}{!uniforme && <MarqueurEtat groupe={l.groupe} prise={l.prise} />}{l.futurlog === true && l.groupe !== 'futurlog' && <MarqueurFuturlog />}{l.serviceAEcrit === true && l.groupe !== 'traitees' && traitements === undefined && <MarqueurService />}{l.nonLu === true && <MarqueurNonLu />}</span>
              {traitements !== undefined && <LigneTraitement t={traitements.get(l.id)} maintenant={maintenant} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Noms des clientes d'une liste de demandes : les noms gardés en base d'abord (lib/noms-clients.ts nomsDesCitations : les manquants et les anciens
// relus après la réponse), une lecture Shopify attendue seulement si aucun n'est gardé ; `panne` : cette lecture n'a pas répondu, la phrase de la
// lecture indisponible (§4) dit pourquoi les noms manquent. Partagé avec l'affichage par cliente (demandes-par-cliente.tsx).
export async function lireNomsDesDemandes(lignes: readonly Pick<LigneDemande, 'id' | 'client' | 'commande'>[], cites: Map<number, string[]>) {
  const citations = regrouper(lignes.map((l) => ({ empreinte: l.client, numeros: [...(l.commande === null ? [] : [l.commande]), ...(cites.get(l.id) ?? [])] })));
  const noms: NomsClients = citations.length === 0 ? {} : await nomsDesCitations(citations).catch(() => null);
  const panne = citations.length > 0 && noms === null ? { etat: 'indisponible' as const, raison: 'erreur' as const, code: null } : null;
  return { noms, panne };
}

type PropsListe = { etiquettes?: EtiquettesLues; lignes: LigneDemande[]; cites: Map<number, string[]>; maintenant: Date; legende?: string; traitements?: ReadonlyMap<number, TraitementLu> };

async function LignesNommees({ lignes, cites, maintenant, legende, traitements, etiquettes }: PropsListe) {
  const { noms, panne } = await lireNomsDesDemandes(lignes, cites);
  return (
    <>
      {panne !== null && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}
      <Lignes lignes={lignes} noms={noms} maintenant={maintenant} legende={legende} traitements={traitements} cites={cites} etiquettes={etiquettes} />
    </>
  );
}

export function ListeDemandesNommees({ lignes, cites, maintenant, legende, traitements, etiquettes }: PropsListe) {
  return (
    <Suspense fallback={<Lignes lignes={lignes} maintenant={maintenant} legende={legende} traitements={traitements} cites={cites} etiquettes={etiquettes} />}>
      <LignesNommees lignes={lignes} cites={cites} maintenant={maintenant} legende={legende} traitements={traitements} etiquettes={etiquettes} />
    </Suspense>
  );
}

// Onglet « Simulé » (lot L3) : le nom de la cliente en tête de ligne, par la même lecture que les autres onglets ; rendu d'abord sans nom.
type PropsSimulees = { lignes: LigneSimulee[]; cites: Map<number, string[]>; maintenant: Date };

async function LignesSimuleesAvecNoms({ lignes, cites, maintenant }: PropsSimulees) {
  const { noms, panne } = await lireNomsDesDemandes(lignes, cites);
  return (
    <>
      {panne !== null && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}
      <LignesSimulees lignes={lignes} noms={noms} maintenant={maintenant} />
    </>
  );
}

export function LignesSimuleesNommees({ lignes, cites, maintenant }: PropsSimulees) {
  return (
    <Suspense fallback={<LignesSimulees lignes={lignes} maintenant={maintenant} />}>
      <LignesSimuleesAvecNoms lignes={lignes} cites={cites} maintenant={maintenant} />
    </Suspense>
  );
}

// Onglet « Suivi du service » (lot S1) : même lecture des noms que les autres onglets ; rendu d'abord sans nom.
type PropsSuivi = { lignes: LigneSuivi[]; cites: Map<number, string[]>; maintenant: Date; legende: string; debut: Date };

async function LignesSuiviAvecNoms({ lignes, cites, ...p }: PropsSuivi) {
  const { noms, panne } = await lireNomsDesDemandes(lignes, cites);
  return (
    <>
      {panne !== null && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}
      <LignesSuivi lignes={lignes} noms={noms} {...p} />
    </>
  );
}

export function LignesSuiviNommees({ lignes, cites, ...p }: PropsSuivi) {
  return (
    <Suspense fallback={<LignesSuivi lignes={lignes} {...p} />}>
      <LignesSuiviAvecNoms lignes={lignes} cites={cites} {...p} />
    </Suspense>
  );
}

// ATTENTES-NOMS : « Ce que le service attend » de l'onglet nomme chaque ligne listée (Futurlog, un geste de l'équipe, un événement : les demandes
// « Réponse de la cliente » sont comptées, listées une seule fois, dessous) par le nom court de la cliente, par la même lecture que la liste
// (lireNomsDesDemandes) ; rendu d'abord avec un squelette, puis avec les noms ; Shopify sans réponse : le sujet, et la phrase de la lecture
// indisponible seulement si la liste dessous ne la dit pas déjà (`banniere`).
type PropsAttentes = {
  attentes: readonly DossierEnAttente[] | null; clientes: readonly Pick<LigneDemande, 'id' | 'client' | 'commande'>[]; cites: Map<number, string[]>;
  maintenant: Date; tri: string; libelles?: ReadonlyMap<number, string>; filtre: boolean; banniere: boolean;
};

async function AttentesAvecNoms({ clientes, cites, banniere, ...p }: PropsAttentes) {
  const { noms, panne } = await lireNomsDesDemandes(clientes, cites);
  const parDemande = noms === null ? null : new Map(clientes.flatMap((c) => {
    const lu = c.client === null ? undefined : noms[c.client];
    const n = nomCourt(lu?.nom);
    return n === null ? [] : [[c.id, n] as const];
  }));
  return (
    <>
      {panne !== null && banniere && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}
      <AttentesConversation {...p} cadre="onglet" noms={parDemande} />
    </>
  );
}

export function AttentesNommees({ clientes, cites, banniere, ...p }: PropsAttentes) {
  if (p.attentes === null || clientes.length === 0) return <AttentesConversation {...p} cadre="onglet" />;
  return <Suspense fallback={<AttentesConversation {...p} cadre="onglet" noms="chargement" />}><AttentesAvecNoms {...p} clientes={clientes} cites={cites} banniere={banniere} /></Suspense>;
}
