// Demandes « Par cliente » (retour de Simon, 2026-11-15) : une carte par cliente, ses demandes du segment dans l'ordre du temps sur un même rail,
// même sur deux commandes ou depuis deux adresses ; « Voir l'historique » déplie ses autres demandes, réglées comprises. Lecture et tri en base
// (lib/demandes-base.ts lireDemandesParCliente), regroupement pur (lib/demandes-clientes.ts).
// Noms : rendu d'abord sur la clé de base, noms en squelette ; puis, Shopify lu, avec les noms et la clé de la commande citée, qui peut réunir deux
// cartes. Le compte et l'avis de borne sont rendus avec les cartes, jamais avant : ils disent toujours ce que montrent les cartes.
// Jamais l'empreinte ni l'identifiant à l'écran, en attribut ou en clé React (la clé d'une carte est sa première demande).
import { attendLEquipe } from '../lib/demandes-etat.ts';
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { etiquetteSujet } from '../lib/perimetre.ts';
import { Suspense } from 'react';
import Link from 'next/link';
import { SourceIndisponible } from '../lib/affichage.tsx';
import { SujetDeLigne } from './etiquettes.tsx';
import type { EtiquettesLues } from './etiquettes.tsx';
import { dateAffichee, ilYa, nomCourt, quand, sujetAffiche, titreDate } from '../lib/demandes.ts';
import type { Vue } from '../lib/demandes.ts';
import type { LectureParCliente, LigneDemandeCliente, TraitementLu } from '../lib/demandes-base.ts';
import { ficheDeCle, regrouperParCliente } from '../lib/demandes-clientes.ts';
import type { GroupeCliente, Tri } from '../lib/demandes-clientes.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import type { NomsClients } from '../lib/nom-affiche.ts';
import { sujetAffine } from '../lib/vocabulaire-categories.ts';
import { DEMANDES } from '../lib/vocabulaire-equipe.ts';
import { LigneTraitement, lireNomsDesDemandes } from './dossiers-nommes.tsx';
import { MarqueurEtat, MarqueurService, MarqueurUrgente } from './marqueur-etat.tsx';

const P = DEMANDES.parCliente;

interface Props {
  lecture: LectureParCliente;
  cites: Map<number, string[]>;
  maintenant: Date;
  vue: Vue;
  tri: Tri;
  total: number; // demandes du segment, en base (compterDemandes)
  hrefParDemande: string;
  etiquettes?: EtiquettesLues;
  traitements?: ReadonlyMap<number, TraitementLu>; // « Traitées par le service » : ce que le service a fait ou aurait fait
}

function nomDuGroupe(noms: NomsClients | undefined, g: GroupeCliente<LigneDemandeCliente>): string | null {
  if (noms === undefined) return null; // lecture en cours
  for (const e of g.empreintes) {
    const n = nomCourt(noms?.[e]?.nom);
    if (n !== null) return n;
  }
  return nomAffiche(noms, g.empreintes[0] ?? null, 'equipe');
}

function Demande({ d, maintenant, traitements, etiquettes }: { etiquettes?: EtiquettesLues; d: LigneDemandeCliente; maintenant: Date; traitements?: ReadonlyMap<number, TraitementLu> }) {
  return (
    <li className="dc-demande">
      <Link href={`/dossiers/${d.id}`}>
        <time className="dc-quand" dateTime={(d.repondueLe ?? d.recuLe).toISOString()} title={titreDate(d.recuSource, d.repondueLe ?? null)} data-date-source={d.repondueLe ? 'reponse' : d.recuSource}>{dateAffichee(d.recuLe, d.recuSource, maintenant, d.repondueLe ?? null)}</time>
        <span className="dc-sujet"><SujetDeLigne lues={etiquettes} id={d.id} sujet={d.sujet} libelle={sujetAffine(sujetAffiche(d.sujet), d.sousCategorie)} /><EtiquettePerimetre perimetre={etiquetteSujet(d.sujet)} /></span>
        {d.commande !== null ? <span className="dc-commande code">{d.commande}</span> : <span className="dc-commande caption secondaire">{P.sansCommande}</span>}
        <span className="dc-etat">{d.urgente === true && attendLEquipe(d.groupe) && <MarqueurUrgente />}<MarqueurEtat groupe={d.groupe} prise={d.prise} />{d.serviceAEcrit === true && d.groupe !== 'traitees' && traitements === undefined && <MarqueurService />}</span>
        {traitements !== undefined && <LigneTraitement t={traitements.get(d.id)} maintenant={maintenant} />}
      </Link>
    </li>
  );
}

function Carte({ g, nom, maintenant, vue, tri, traitements, etiquettes }: { etiquettes?: EtiquettesLues; g: GroupeCliente<LigneDemandeCliente>; nom: string | null; maintenant: Date; vue: Vue; tri: Tri; traitements?: ReadonlyMap<number, TraitementLu> }) {
  const id = `dc-cliente-${g.demandes[0]!.id}`;
  const fiche = ficheDeCle(g.cle);
  const bilan = P.bilan(g.etat);
  const quandPhrase = tri === 'attente' && vue !== 'reglees'
    ? (g.premiereSource === 'gmail' ? P.enAttenteDepuis(ilYa(g.premiere, maintenant)) : P.luIlYa(ilYa(g.premiere, maintenant)))
    : (g.derniereSource === 'gmail' ? P.dernierMessage(quand(g.derniere, maintenant)) : P.dernierMessageLu(quand(g.derniere, maintenant)));
  return (
    <article className="dc-carte" aria-labelledby={id}>
      <header className="dc-tete">
        <div className="dc-titre-bloc">
          <h2 id={id} className="display-sm dc-nom">{nom ?? <span className="squelette dc-squelette-nom" aria-label={DEMANDES.nomEnCours} />}</h2>
          <p className="dc-resume">{`${P.resume(g.demandes.length, g.commandes)}, ${quandPhrase}.`}</p>
          {/* Après le résumé de l'onglet, à sa taille : ce que l'onglet montre, puis toutes ses demandes. */}
          {bilan !== '' && <p className="dc-bilan" data-bilan>{bilan}</p>}
        </div>
        {fiche !== null && <Link className="bouton bouton-secondaire dc-fiche" href={fiche}>{P.ficheCliente}</Link>}
      </header>
      <ol className="dc-rail" aria-label={P.sesDemandes}>
        {g.demandes.map((d) => <Demande key={d.id} d={d} maintenant={maintenant} traitements={traitements} etiquettes={etiquettes} />)}
      </ol>
      {g.historique.length > 0 && (
        <details className="dc-historique">
          <summary className="dm-details-resume dc-historique-resume">
            <span className="fort">{P.historique}</span>
            <span className="secondaire">{P.historiqueNombre(g.historiqueTotal)}</span>
          </summary>
          {g.historiqueTotal > g.historique.length && <p className="caption secondaire dc-historique-borne">{P.historiqueBorne(g.historique.length)}</p>}
          <ol className="dc-rail dc-rail-passe" aria-label={P.historiqueListe}>
            {g.historique.map((d) => <Demande key={d.id} d={d} maintenant={maintenant} etiquettes={etiquettes} />)}
          </ol>
        </details>
      )}
    </article>
  );
}

function Cartes({ p, noms }: { p: Props; noms?: NomsClients }) {
  const idsCommande: Record<string, string | null> = {};
  if (noms) for (const [e, n] of Object.entries(noms)) idsCommande[e] = n.id;
  const groupes = regrouperParCliente(p.lecture.segment, p.lecture.historique, p.tri, idsCommande, p.lecture.totaux, p.lecture.etats);
  const montrees = groupes.reduce((n, g) => n + g.demandes.length, 0);
  return (
    <>
      {p.lecture.coupe
        ? (
          <p className="dc-compte">
            {P.borne(montrees, groupes.length, p.total)}{' '}<Link href={p.hrefParDemande}>{P.voirParDemande}</Link>
          </p>
        )
        : <p className="dc-compte">{P.compte(montrees, groupes.length)}</p>}
      <div className="dc-cartes">
        {groupes.map((g) => <Carte etiquettes={p.etiquettes} key={g.demandes[0]!.id} g={g} nom={nomDuGroupe(noms, g)} maintenant={p.maintenant} vue={p.vue} tri={p.tri} traitements={p.traitements} />)}
      </div>
    </>
  );
}

async function CartesNommees({ p }: { p: Props }) {
  const { noms, panne } = await lireNomsDesDemandes(p.lecture.segment, p.cites);
  return (
    <>
      {panne !== null && <SourceIndisponible source="Shopify" lecture={panne} role="equipe" />}
      <Cartes p={p} noms={noms} />
    </>
  );
}

export function DemandesParCliente(p: Props) {
  return (
    <Suspense fallback={<Cartes p={p} />}>
      <CartesNommees p={p} />
    </Suspense>
  );
}
