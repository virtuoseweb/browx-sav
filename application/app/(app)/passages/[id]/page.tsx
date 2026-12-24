// Un passage (phase 5) : ses comptes, en clair quand ils sont connus (jobs/passage.ts), et ses décisions par page. Lecture seule.
// Pas de loading.tsx ici : le passage est lu par sa clé avant tout envoi, pour qu'un passage introuvable réponde 404 (notFound() après
// le début du flux répondrait 200). Seules les décisions, la partie lente, arrivent en flux derrière un squelette.
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PAR_PAGE, passage, requeteDecisionsDuPassage } from '../../../../../store/tableau.ts';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { EnTete, EtatVide, Marqueur, ModeMarqueur, Pagination, SqueletteTableau, StatutPassageMarqueur, TableauDecisions, dateParis } from '../../../../lib/affichage.tsx';
import { libelleErreurPassage } from '../../../../lib/journal-reglages.ts';
import { libelleReponse, minusculeInitiale } from '../../../../lib/libelles.ts';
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
  manuels_seulement: 'Passage des messages de l\'équipe', fil_seulement: 'Passage d\'un seul fil', campagne_seulement: 'Passage d\'une campagne', cibles_ecrites: 'Cibles de campagne écrites',
  // SPAM-REMONTE-1223 : e-mails de clientes tombés dans le spam.
  spam_remontes: 'E-mails remontés du spam', spam_a_remonter: 'E-mails du spam à remonter (passage d\'essai, rien n\'est déplacé)',
  spam_en_echec: 'Échecs de la remontée du spam', spam_reporte: 'Lecture du spam reportée au passage suivant',
  spam_liste_tronquee: 'Spam trop plein pour être listé en entier',
  // ALERTES-FUTURLOG-1224 : e-mails automatiques de Futurlog et commandes qu'il bloque.
  commandes_en_erreur: 'Commandes bloquées chez Futurlog', commandes_en_erreur_illisibles: 'Commandes bloquées non lues (liste précédente gardée)', commandes_en_erreur_non_gardees: 'Commandes bloquées non enregistrées',
  alertes_futurlog_erreur: 'Alertes « commande en erreur » lues', alertes_futurlog_livraison: 'Alertes « problème de livraison » lues', alertes_futurlog_forme_inconnue: 'Alertes de Futurlog non reconnues',
  alertes_futurlog_illisibles: 'Alertes de Futurlog illisibles, à relire', alertes_futurlog_reportees: 'Alertes de Futurlog reportées au passage suivant', alertes_futurlog_non_gardees: 'Alertes de Futurlog non enregistrées',
  alertes_futurlog_en_echec: 'Échecs du relevé des alertes de Futurlog',
  // Lot E1 : réponses tapées dans Gmail et auteur du dernier message de chaque fil lu.
  fils_listes_envoyes: 'Fils listés parmi les messages envoyés',
  relecture_reponse_equipe: 'Fils relus après une réponse de l\'équipe',
  relecture_en_echec: 'Échecs de la liste des messages envoyés',
  relecture_lecture_en_echec: 'Fils relus restés illisibles (sans effet)',
  dernier_auteur_cliente: 'Fils dont le dernier message vient de la cliente',
  dernier_auteur_equipe: 'Fils dont le dernier message est une réponse tapée dans Gmail',
  dernier_auteur_service: 'Fils dont le dernier message est un envoi du service ou de l\'application',
  dernier_auteur_inconnu: 'Fils dont le dernier message est illisible',
  dernier_auteur_en_echec: 'Échecs de lecture de l\'auteur du dernier message',
};

function libelle(cle: string): { texte: string; code: string | null } {
  if (LIBELLES[cle]) return { texte: LIBELLES[cle], code: null };
  if (cle.startsWith('route_')) return { texte: `Décisions : ${minusculeInitiale(libelleReponse(cle.slice('route_'.length), null))}`, code: cle.slice('route_'.length) };
  if (cle.startsWith('aujourdhui_')) return { texte: `Route du jour : ${minusculeInitiale(libelleReponse(cle.slice('aujourdhui_'.length), null))}`, code: cle.slice('aujourdhui_'.length) };
  if (cle.startsWith('echec_classifieur_')) return { texte: 'Échec de classifieur', code: cle.slice('echec_classifieur_'.length) };
  return { texte: cle, code: null };
}

// Décisions du passage, page par page (`apres` : id de la dernière décision de la page précédente).
async function DecisionsDuPassage({ id, apres }: { id: number; apres: number | null }) {
  const lignes = await requeteDecisionsDuPassage(base().db, id, apres, PAR_PAGE);
  if (lignes.length === 0 && apres === null) return <EtatVide variante="ligne">Aucune décision dans ce passage.</EtatVide>;
  return (
    <>
      {lignes.length === 0 ? <EtatVide variante="ligne">Aucune décision après celles déjà vues.</EtatVide> : <TableauDecisions lignes={lignes} legende="Décisions du passage, dans l'ordre d'écriture" />}
      <Pagination premiere={apres === null ? null : `/passages/${id}`} suivante={lignes.length === PAR_PAGE ? `/passages/${id}?apres=${lignes.at(-1)!.id}` : null} />
    </>
  );
}

export default async function Passage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const id = lireId((await params).id);
  if (id === null) notFound();
  const apres = lireId((await searchParams).apres);
  const p = await passage(base().db, id);
  if (p === null) notFound();
  const comptes = Object.entries(p.comptes ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return (
    <>
      <EnTete ariane={[{ href: '/passages', libelle: 'Passages' }]} titre={`Passage n° ${p.id}`} phrase={`Démarré le ${dateParis(p.debut)}${p.fin ? `, clos le ${dateParis(p.fin)}` : ', en cours'}.`} />
      <section className="carte carte-synthese" aria-labelledby="titre-etat">
        <h2 id="titre-etat" className="display-sm">État</h2>
        <span className="rangee">
          <StatutPassageMarqueur statut={p.statut} /><ModeMarqueur mode={p.mode} comptes={p.comptes} />
          <Marqueur famille="etat-clos">{p.comptes?.manuels_seulement || p.comptes?.fil_seulement || p.comptes?.campagne_seulement ? 'application' : p.planifie ? 'planifié' : 'manuel'}</Marqueur>
          {p.comptes?.rejeu !== undefined && <Marqueur famille="etat-attention">rejeu</Marqueur>}
          {p.erreur && <Marqueur famille="etat-echec" titre={p.erreur}><span data-mesure="erreur">{libelleErreurPassage(p.erreur)}</span></Marqueur>}
        </span>
      </section>
      <section className="section" aria-labelledby="titre-comptes">
        <h2 id="titre-comptes" className="display-sm">Comptes</h2>
        {comptes.length === 0 ? (
          <EtatVide variante="ligne">Aucun compte écrit pour ce passage.</EtatVide>
        ) : (
          <dl className="comptes" data-mesure="comptes">
            {comptes.map(([cle, n]) => {
              const l = libelle(cle);
              return (
                <div key={cle} className="compte">
                  <dt title={l.code ?? undefined}>{l.texte}</dt>
                  <dd className="nombre">{n}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>
      <section className="section" aria-labelledby="titre-decisions">
        <h2 id="titre-decisions" className="display-sm">Décisions du passage</h2>
        <Suspense key={apres ?? 0} fallback={<SqueletteTableau />}><DecisionsDuPassage id={id} apres={apres} /></Suspense>
      </section>
    </>
  );
}
