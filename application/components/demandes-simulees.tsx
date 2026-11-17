// Onglet « Simulé » de Demandes (lot L3, docs/ux-equipe.md « Simulé ») : trois comptes en mots simples, la répartition des demandes laissées à l'équipe,
// puis une ligne par demande : nom de la cliente, sujet, ce que le service aurait fait (réponse type, réclamation Futurlog ou « il vous l'aurait laissée : raison »), lien vers la
// demande (les noms : LignesSimuleesNommees, components/dossiers-nommes.tsx). Composant serveur, lecture seule : aucun bouton, rien n'est envoyé. Le service n'agit pas, et le dit : les comptes ne maquillent rien.
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { dateAffichee, nomCourt, sujetAffiche, titreDate } from '../lib/demandes.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import { GENRES_SIMULES, genreSimule, phraseSimulee } from '../lib/simule.ts';
import type { BilanSimule, GenreSimule } from '../lib/simule.ts';
import type { LigneSimulee } from '../lib/simule-base.ts';
import type { NomsClients } from '../lib/nom-affiche.ts';
import { ORDRE_RAISONS_SIMULEES, RAISONS_SIMULEES } from '../lib/vocabulaire-categories.ts';
import { DEMANDES, SIMULE } from '../lib/vocabulaire-equipe.ts';

// Réponse d'attente : la demande revient à l'équipe, même marque qu'une demande laissée.
const FAMILLE: Record<GenreSimule, Famille> = { repond: 'etat-envoi', attente: 'etat-attention', reclamation: 'etat-envoi', laisse: 'etat-attention', rien: 'etat-clos', pasSimulee: 'etat-clos' };
// Les demandes « pas encore simulées » et « rien à faire » se lisent dans les comptes, jamais cachées.
const ORDRE_COMPTES: readonly GenreSimule[] = GENRES_SIMULES;

export function BilanSimuleVue({ bilan }: { bilan: BilanSimule }) {
  const agit = bilan.comptes.repond + bilan.comptes.reclamation;
  const lues = bilan.total - bilan.comptes.pasSimulee;
  const sansModele = bilan.raisons.sans_modele;
  return (
    <section className="dm-simule-bilan" aria-labelledby="titre-simule-comptes" data-bilan-simule>
      <h2 id="titre-simule-comptes" className="dm-etiquette">{SIMULE.titreComptes}</h2>
      <dl className="dm-simule-comptes">
        {ORDRE_COMPTES.map((g) => (
          <div key={g} data-compte-simule={g}>
            <dt>{SIMULE.comptes[g]}</dt>
            <dd>{bilan.comptes[g]}</dd>
          </div>
        ))}
      </dl>
      {bilan.total > 0 && (
        <p className="marge-nulle" data-honnete-simule>
          {[SIMULE.honnete(agit, lues), sansModele > 0 ? SIMULE.sansModele(sansModele) : '', bilan.comptes.pasSimulee > 0 ? SIMULE.pasSimuleeNote(bilan.comptes.pasSimulee) : ''].filter((x) => x !== '').join(' ')}
        </p>
      )}
      {bilan.comptes.laisse > 0 && (
        <div data-raisons-simule>
          <h3 className="dm-etiquette">{SIMULE.titreRaisons}</h3>
          <ul className="dm-service-liste">
            {ORDRE_RAISONS_SIMULEES.filter((r) => bilan.raisons[r] > 0).map((r) => <li key={r} data-raison-simule={r}>{RAISONS_SIMULEES[r]} : {bilan.raisons[r]}</li>)}
          </ul>
        </div>
      )}
      <p className="caption secondaire marge-nulle">{SIMULE.nonSimule}</p>
    </section>
  );
}

// Le nom court de la cliente en tête de ligne, comme dans les autres onglets (même lecture Shopify, lib/noms-clients.ts) : rendu d'abord sans nom
// (un squelette), puis avec ; `noms` absent = lecture en cours.
export function LignesSimulees({ lignes, maintenant, noms }: { lignes: LigneSimulee[]; maintenant: Date; noms?: NomsClients }) {
  return (
    <ul className="dm-lignes" aria-label={SIMULE.legende} data-lignes-simulees>
      {lignes.map((l) => {
        const g = genreSimule(l.decision);
        // Même règle que les autres onglets (components/dossiers-nommes.tsx) : jamais l'empreinte, « Nom indisponible » sans nom vérifié.
        const nom = noms === undefined ? null : nomCourt(l.client === null || noms === null ? undefined : noms[l.client]?.nom) ?? nomAffiche(noms, l.client, 'equipe');
        return (
          <li key={l.id} className="dm-ligne" data-demande={l.id} data-genre-simule={g}>
            <Link href={`/dossiers/${l.id}`}>
              <span className="dm-ligne-nom">{nom ?? <span className="squelette dm-squelette-nom" aria-label={DEMANDES.nomEnCours} />}</span>
              <span className="dm-ligne-sujet">{sujetAffiche(l.sujet)}</span>
              <time className="dm-ligne-quand" dateTime={l.recuLe.toISOString()} title={titreDate(l.recuSource, null)}>{dateAffichee(l.recuLe, l.recuSource, maintenant, null)}</time>
              <span className="dm-ligne-etat"><Marqueur famille={FAMILLE[g]}>{SIMULE.comptes[g].charAt(0).toLocaleUpperCase('fr-FR') + SIMULE.comptes[g].slice(1)}</Marqueur></span>
              <span className="dm-ligne-traitement" data-traitement>
                <span className="dm-traitement-service">{phraseSimulee(l.decision)}</span>
                {l.decision !== null && <span className="dm-traitement-equipe secondaire">{l.decision.source === 'simulation' ? SIMULE.ligne.simulation : SIMULE.ligne.lecture}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
