// VUE CLIENT (lot C, 2026-11-19), partagée par /clients/[empreinte] et /clients/shopify/[id] : ce qui attend pour la cliente (la même lecture que
// « Ce que le service attend » de Demandes, lib/demandes-base.ts lireAttentesDuService, réduite à ses demandes : sa réponse, Futurlog, un geste de
// l'équipe, un événement, avec l'ancienneté) et ses fiches de remboursement réelles (store/remboursements.ts fichesDesDossiers), chacune en lien vers
// sa demande. Lectures de la base seules ; une lecture en échec le dit en mots, la page se lit sans elle. Classes existantes (docs/design.md).
import 'server-only';
import Link from 'next/link';
import { AttentesConversation, anciennete } from './attentes-conversation.tsx';
import { Marqueur, Section } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { base } from '../lib/base.ts';
import { lireAttentesDuService, sujetsDesDossiers } from '../lib/demandes-base.ts';
import { sujetAffiche } from '../lib/demandes.ts';
import { nomDuLien } from '../lib/journal.ts';
import { ATTENTES_CONVERSATION, FICHE_CLIENTE, REMBOURSEMENT } from '../lib/vocabulaire-equipe.ts';
import { euros } from '../../core/remboursement.ts';
import type { EtatFiche } from '../../core/remboursement.ts';
import type { DossierEnAttente } from '../../store/attentes.ts';
import { fichesDesDossiers } from '../../store/remboursements.ts';
import type { FicheLue } from '../../store/remboursements.ts';

const FAMILLE_FICHE: Record<EtatFiche, Famille> = { a_valider: 'etat-attention', a_faire_shopify: 'etat-attention', faite: 'etat-envoi', refusee: 'etat-clos', sans_objet: 'etat-clos', rembourse_en_cours: 'etat-attention', ambigu: 'etat-attention' };

export function SuiviClienteVue({ attentes, libelles, fiches, maintenant }: {
  attentes: readonly DossierEnAttente[] | null; libelles?: ReadonlyMap<number, string>; fiches: readonly FicheLue[] | null; maintenant: Date;
}) {
  return (
    <div className="pile" data-suivi-cliente="">
      {attentes !== null && attentes.length > 0 ? <AttentesConversation attentes={attentes} maintenant={maintenant} tri="attente" libelles={libelles} /> : (
        <Section titre={ATTENTES_CONVERSATION.titre} id="titre-suivi-attentes">
          <p className="secondaire marge-nulle" data-attentes-cliente={attentes === null ? 'illisible' : 'vide'}>{attentes === null ? FICHE_CLIENTE.suiviIllisible : FICHE_CLIENTE.rienEnAttente}</p>
        </Section>
      )}
      <Section titre={FICHE_CLIENTE.titreRemboursements} id="titre-suivi-remboursements">
        {fiches === null ? <p className="secondaire marge-nulle" data-fiches-cliente="illisible">{REMBOURSEMENT.illisible}</p>
          : fiches.length === 0 ? <p className="secondaire marge-nulle" data-fiches-cliente="vide">{FICHE_CLIENTE.aucunRemboursement}</p> : (
            <ul className="dm-lignes" aria-label={FICHE_CLIENTE.titreRemboursements} data-fiches-cliente={fiches.length}>
              {fiches.map((f) => {
                const j = anciennete(f.creeLe, maintenant);
                return (
                  <li key={f.id} className="dm-ligne" data-fiche={f.id} data-etat={f.etat}>
                    <Link href={`/dossiers/${f.dossierId}`} aria-label={`${FICHE_CLIENTE.voirDemande} : ${FICHE_CLIENTE.remboursement(f.commande, null)}`}>
                      <span className="dm-ligne-nom">{FICHE_CLIENTE.remboursement(f.commande, f.montantProposeCentimes === null ? null : euros(f.montantProposeCentimes))}</span>
                      <span className="dm-ligne-sujet">{libelles?.get(f.dossierId) ?? ATTENTES_CONVERSATION.demande}</span>
                      <time className="dm-ligne-quand" dateTime={f.creeLe.toISOString()} data-anciennete={j}>{FICHE_CLIENTE.ilYa(j)}</time>
                      <span className="dm-ligne-etat"><Marqueur famille={FAMILLE_FICHE[f.etat]}>{REMBOURSEMENT.etat[f.etat]}</Marqueur></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
      </Section>
    </div>
  );
}

// Les attentes du service réduites aux demandes de la cliente (jamais celles d'une autre).
export const attentesDe = (l: readonly DossierEnAttente[], ids: readonly number[]): DossierEnAttente[] => { const garde = new Set(ids); return l.filter((a) => garde.has(a.dossierId)); };

// Lecture pour une liste de demandes (celles de la cliente) : attentes du service réduites à ces demandes, sujets, fiches réelles.
export async function SuiviCliente({ ids, maintenant }: { ids: readonly number[]; maintenant: Date }) {
  const { db } = base();
  const [attentes, fiches] = await Promise.all([
    ids.length === 0 ? Promise.resolve([]) : lireAttentesDuService(db, maintenant).then((l) => attentesDe(l, ids)).catch(() => null),
    fichesDesDossiers(db, ids).catch(() => null),
  ]);
  const nommes = [...new Set([...(attentes ?? []).map((a) => a.dossierId), ...(fiches ?? []).map((f) => f.dossierId)])];
  const libelles = nommes.length === 0 ? undefined : await sujetsDesDossiers(db, nommes)
    .then((m) => new Map([...m].map(([id, cle]) => [id, nomDuLien(null, sujetAffiche(cle))]))).catch(() => undefined);
  return <SuiviClienteVue attentes={attentes} libelles={libelles} fiches={fiches} maintenant={maintenant} />;
}
