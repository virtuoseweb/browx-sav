// Un passage (phase 5) : ses comptes, en clair quand ils sont connus (jobs/passage.ts), et ses décisions par page. Lecture seule.
// Pas de loading.tsx ici : le passage est lu par sa clé avant tout envoi, pour qu'un passage introuvable réponde 404 (notFound() après
// le début du flux répondrait 200). Seules les décisions, la partie lente, arrivent en flux derrière un squelette.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PAR_PAGE, passage, requeteDecisionsDuPassage } from '../../../../../store/tableau.ts';
import { base } from '../../../../lib/base.ts';
import { EnTete, EtatVide, Marqueur, ModeMarqueur, Pagination, Squelette, StatutPassageMarqueur, TableauDecisions, dateParis } from '../../../../lib/affichage.tsx';
import { lireId } from '../../../../lib/filtres.ts';
import type { Recherche } from '../../../../lib/filtres.ts';

export const metadata = { title: 'Passage · SAV Brow.X' };

// Comptes écrits par jobs/passage.ts ; un compte inconnu s'affiche sous sa clé. Les comptes par route et du jour suivent leur préfixe.
const LIBELLES: Record<string, string> = {
  fils_listes: 'Fils listés', fils_retenus: 'Fils retenus', plafond_atteint: 'Plafond de lecture atteint', deja_decide_sans_lecture: 'Fils inchangés, non relus',
  decisions: 'Décisions', appels_classifieur: 'Appels aux classifieurs', tokens_entree: 'Jetons en entrée', tokens_sortie: 'Jetons en sortie',
  erreur_lecture: 'Erreurs de lecture', lecture_impossible: 'Lectures impossibles', formulaire_illisible: 'Formulaires illisibles',
  apres_decision_en_echec: 'Échecs après décision', doublon_planifie_rattache: 'Doublons rattachés à un envoi planifié',
  doublon_non_authentifie: 'Doublons non authentifiés', commandes_futurlog: 'Commandes lues dans Futurlog', classification_reportee: 'Classifications reportées',
  exception_non_ecrite: 'Exceptions non écrites', rejeu: 'Rejeu', jours: 'Jours rejoués',
};

function libelle(cle: string): { texte: string; code: string | null } {
  if (LIBELLES[cle]) return { texte: LIBELLES[cle], code: null };
  if (cle.startsWith('route_')) return { texte: 'Décisions de route', code: cle.slice('route_'.length) };
  if (cle.startsWith('aujourdhui_')) return { texte: 'Route du jour', code: cle.slice('aujourdhui_'.length) };
  if (cle.startsWith('echec_classifieur_')) return { texte: 'Échec de classifieur', code: cle.slice('echec_classifieur_'.length) };
  return { texte: cle, code: null };
}

// Décisions du passage, page par page (`apres` : id de la dernière décision de la page précédente).
async function DecisionsDuPassage({ id, apres }: { id: number; apres: number | null }) {
  const lignes = await requeteDecisionsDuPassage(base().db, id, apres, PAR_PAGE);
  if (lignes.length === 0 && apres === null) return <EtatVide>Aucune décision dans ce passage.</EtatVide>;
  return (
    <>
      {lignes.length === 0 ? <EtatVide>Aucune décision après celles déjà vues.</EtatVide> : <TableauDecisions lignes={lignes} legende="Décisions du passage, dans l'ordre d'écriture" />}
      <Pagination premiere={apres === null ? null : `/passages/${id}`} suivante={lignes.length === PAR_PAGE ? `/passages/${id}?apres=${lignes.at(-1)!.id}` : null} />
    </>
  );
}

export default async function Passage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Recherche> }) {
  const id = lireId((await params).id);
  if (id === null) notFound();
  const apres = lireId((await searchParams).apres);
  const p = await passage(base().db, id);
  if (p === null) notFound();
  const comptes = Object.entries(p.comptes ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <nav aria-label="Fil d'Ariane" className="ariane"><Link href="/passages">Passages</Link></nav>
      <EnTete titre={`Passage #${p.id}`} phrase={`Démarré le ${dateParis(p.debut)}${p.fin ? `, clos le ${dateParis(p.fin)}` : ', en cours'}.`} />
      <section className="carte carte-synthese" aria-labelledby="titre-etat">
        <h2 id="titre-etat" className="display-sm">État</h2>
        <span className="rangee">
          <StatutPassageMarqueur statut={p.statut} /><ModeMarqueur mode={p.mode} />
          <Marqueur famille="etat-clos">{p.comptes?.manuels_seulement || p.comptes?.fil_seulement || p.comptes?.campagne_seulement ? 'application' : p.planifie ? 'planifié' : 'manuel'}</Marqueur>
          {p.comptes?.rejeu !== undefined && <Marqueur famille="etat-attention">rejeu</Marqueur>}
          {p.erreur && <span className="code" data-mesure="erreur">{p.erreur}</span>}
        </span>
      </section>
      <section className="section" aria-labelledby="titre-comptes">
        <h2 id="titre-comptes" className="display-sm">Comptes</h2>
        {comptes.length === 0 ? (
          <EtatVide>Aucun compte écrit pour ce passage.</EtatVide>
        ) : (
          <dl className="comptes" data-mesure="comptes">
            {comptes.map(([cle, n]) => {
              const l = libelle(cle);
              return (
                <div key={cle} className="compte">
                  <dt>{l.texte}{l.code !== null && <> <span className="code">{l.code}</span></>}</dt>
                  <dd className="nombre">{n}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
      <section className="section" aria-labelledby="titre-decisions">
        <h2 id="titre-decisions" className="display-sm">Décisions du passage</h2>
        <Suspense key={apres ?? 0} fallback={<Squelette />}><DecisionsDuPassage id={id} apres={apres} /></Suspense>
      </section>
    </>
  );
}
