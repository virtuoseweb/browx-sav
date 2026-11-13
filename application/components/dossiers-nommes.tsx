// Tableau des dossiers avec le nom de la cliente (lot L13) : rendu d'abord avec les empreintes, puis avec les noms dès que Shopify a répondu
// (lecture bornée, lib/noms-clients.ts). Un Shopify lent ou en panne ne retarde pas la page et ne la fait pas échouer.
import { Suspense } from 'react';
import type { ComponentProps } from 'react';
import { nomsDesDossiers } from '../lib/noms-clients.ts';
import { TableDossiers } from './crm.tsx';
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { nomCourt, quandCourt, sujetAffiche } from '../lib/demandes.ts';
import type { LigneDemande } from '../lib/demandes-base.ts';
import { lireNomsClients } from '../lib/lecture-directe.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import { regrouper } from '../lib/noms-clients.ts';
import type { NomsClients } from '../lib/noms-clients.ts';
import { DEMANDES, ETATS_DEMANDE, GROUPES_DEMANDES } from '../lib/vocabulaire-equipe.ts';
import type { EtatDemande } from '../lib/vocabulaire-equipe.ts';

type Props = Omit<ComponentProps<typeof TableDossiers>, 'noms'>;

async function Nomme(props: Props) {
  const noms = await nomsDesDossiers(props.dossiers).catch(() => null);
  return <TableDossiers {...props} noms={noms} />;
}

export function TableDossiersNommes(props: Props) {
  return <Suspense fallback={<TableDossiers {...props} />}><Nomme {...props} /></Suspense>;
}

// --- Lot U4 : la liste des Demandes de l'équipe (docs/ux-equipe.md §3.2) ---
// Une ligne par demande : nom court de la cliente, sujet, dernier message, état en mots ; la ligne entière est le lien (cible de 48 px, une carte au
// téléphone). Le nom suit la même lecture que le tableau ci-dessus (lireNomsClients, une requête pour la page) : rendu d'abord sans nom (un
// squelette), puis avec. Jamais l'empreinte : sans nom vérifié, « Nom indisponible » ou « Cliente sans compte Shopify » (lib/nom-affiche.ts).

const FAMILLE_GROUPE = { aVous: 'etat-attention', service: 'etat-envoi', reglees: 'etat-clos' } as const satisfies Record<LigneDemande['groupe'], Famille>;

// État en mots : « À vous de répondre », « Réglée », « Vous vous en occupez » ; chez le service, ce qu'il attend (« Réponse de la cliente attendue »).
function etatEnMots(l: LigneDemande): string {
  if (l.groupe === 'aVous') return GROUPES_DEMANDES.aVous;
  if (l.groupe === 'reglees') return ETATS_DEMANDE.CLOS;
  if (l.prise) return ETATS_DEMANDE.HUMAIN; // prise par l'équipe, réponse partie : elle attend la cliente
  return Object.hasOwn(ETATS_DEMANDE, l.etat) ? ETATS_DEMANDE[l.etat as EtatDemande] : GROUPES_DEMANDES.service;
}

function nomDeLigne(noms: NomsClients | undefined, l: LigneDemande): string | null {
  if (noms === undefined) return null; // lecture en cours
  const lu = l.client === null || noms === null ? undefined : noms[l.client];
  return nomCourt(lu?.nom) ?? nomAffiche(noms, l.client, 'equipe');
}

function Lignes({ lignes, noms, maintenant }: { lignes: LigneDemande[]; noms?: NomsClients; maintenant: Date }) {
  return (
    <ul className="dm-lignes" aria-label={DEMANDES.legende}>
      {lignes.map((l) => {
        const nom = nomDeLigne(noms, l);
        return (
          <li key={l.id} className="dm-ligne" data-demande={l.id} data-groupe-demande={l.groupe}>
            <Link href={`/dossiers/${l.id}`}>
              <span className="dm-ligne-nom">{nom ?? <span className="squelette dm-squelette-nom" aria-label={DEMANDES.nomEnCours} />}</span>
              <span className="dm-ligne-sujet">{sujetAffiche(l.sujet)}</span>
              <time className="dm-ligne-quand" dateTime={l.majLe.toISOString()}>{quandCourt(l.majLe, maintenant)}</time>
              <span className="dm-ligne-etat"><Marqueur famille={FAMILLE_GROUPE[l.groupe]}>{etatEnMots(l)}</Marqueur></span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

async function LignesNommees({ lignes, cites, maintenant }: { lignes: LigneDemande[]; cites: Map<number, string[]>; maintenant: Date }) {
  const citations = regrouper(lignes.map((l) => ({ empreinte: l.client, numeros: [...(l.commande === null ? [] : [l.commande]), ...(cites.get(l.id) ?? [])] })));
  const lecture = citations.length === 0 ? null : await lireNomsClients(process.env, citations).catch(() => null);
  const noms: NomsClients = citations.length === 0 ? {} : lecture?.etat === 'ok' ? lecture.valeur : null;
  return <Lignes lignes={lignes} noms={noms} maintenant={maintenant} />;
}

export function ListeDemandesNommees({ lignes, cites, maintenant }: { lignes: LigneDemande[]; cites: Map<number, string[]>; maintenant: Date }) {
  return (
    <Suspense fallback={<Lignes lignes={lignes} maintenant={maintenant} />}>
      <LignesNommees lignes={lignes} cites={cites} maintenant={maintenant} />
    </Suspense>
  );
}
