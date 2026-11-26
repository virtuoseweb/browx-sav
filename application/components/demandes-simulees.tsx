// Onglet « Simulé » de Demandes (lot L3, puis lot 0) : en haut, « traité seul de bout en bout » sur le total des demandes, les comptes par issue, les notes d'honnêteté et
// l'endroit où le service se serait arrêté ; puis une ligne par demande : nom de la cliente, sujet, ce que le service aurait fait à chaque étape, lien vers la
// demande (les noms : LignesSimuleesNommees, components/dossiers-nommes.tsx). Composant serveur, lecture seule : aucun bouton, rien n'est envoyé. Le service n'agit pas, et le dit : les comptes ne maquillent rien.
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { etiquetteSujet } from '../lib/perimetre.ts';
import { Fragment } from 'react';
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { dateAffichee, nomCourt, sujetAffiche, titreDate } from '../lib/demandes.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import { ISSUES_PARCOURS, libelleCause, phraseParcours, phraseSimulee } from '../lib/simule.ts';
import type { BilanParcours } from '../lib/simule.ts';
import type { LigneSimulee } from '../lib/simule-base.ts';
import type { NomsClients } from '../lib/nom-affiche.ts';
import { RANG_MAX } from '../../store/schema-simulations.ts';
import { DEMANDES, SIMULE } from '../lib/vocabulaire-equipe.ts';

type Marque = keyof typeof SIMULE.marqueur;
const FAMILLE: Record<Marque, Famille> = { seul: 'etat-envoi', seulRien: 'etat-clos', reclamationOuverte: 'etat-attention', arrete: 'etat-attention', diverge: 'etat-attention', nonMesurable: 'etat-clos', pasSimulee: 'etat-clos' };

export function BilanSimuleVue({ bilan }: { bilan: BilanParcours }) {
  const { issues } = bilan;
  const notes = [SIMULE.noteEtapes, SIMULE.noteBaisse, issues.reclamationOuverte > 0 ? SIMULE.noteReclamation : '', issues.nonMesurable > 0 ? SIMULE.noteNonMesurable(RANG_MAX) : '', issues.pasSimulee > 0 ? SIMULE.pasSimuleeNote(issues.pasSimulee) : ''].filter((x) => x !== '');
  return (
    <section className="dm-simule-bilan" aria-labelledby="titre-simule-comptes" data-bilan-simule>
      <h2 id="titre-simule-comptes" className="dm-etiquette">{SIMULE.titreComptes}</h2>
      {bilan.total > 0 && <p className="marge-nulle" data-tete-simule>{SIMULE.tete(issues.seul, bilan.total)}</p>}
      <dl className="dm-simule-comptes">
        {ISSUES_PARCOURS.map((i) => (
          <Fragment key={i}>
            <div data-compte-simule={i}>
              <dt>{SIMULE.comptes[i]}</dt>
              <dd>{issues[i]}</dd>
            </div>
            {i === 'seul' && bilan.sansReponse > 0 && <div data-compte-simule="sansReponse"><dt>{SIMULE.comptes.sansReponse}</dt><dd>{bilan.sansReponse}</dd></div>}
          </Fragment>
        ))}
      </dl>
      <p className="caption secondaire marge-nulle" data-notes-simule>{notes.join(' ')}</p>
      {bilan.arrets.length > 0 && (
        <div data-arrets-simule>
          <h3 className="dm-etiquette">{SIMULE.titreArrets}</h3>
          <ul className="dm-service-liste">
            {bilan.arrets.map((a) => <li key={`${a.etape}-${a.cause}`} data-arret-simule={`${a.etape}-${a.cause}`}>{SIMULE.arret(a.etape, libelleCause(a.cause), a.n)}</li>)}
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
        const p = l.parcours;
        const secondaire = p.issue === 'reclamationOuverte' ? SIMULE.ligne.reclamation : p.issue !== 'arrete' && !p.sansReponse && p.derniere !== null ? SIMULE.ligne.derniere(phraseSimulee(p.derniere)) : null;
        const marque: Marque = p.issue === 'seul' && p.sansReponse ? 'seulRien' : p.issue;
        // Même règle que les autres onglets (components/dossiers-nommes.tsx) : jamais l'empreinte, « Nom indisponible » sans nom vérifié.
        const nom = noms === undefined ? null : nomCourt(l.client === null || noms === null ? undefined : noms[l.client]?.nom) ?? nomAffiche(noms, l.client, 'equipe');
        return (
          <li key={l.id} className="dm-ligne" data-demande={l.id} data-issue-simule={p.issue}>
            <Link href={`/dossiers/${l.id}`}>
              <span className="dm-ligne-nom">{nom ?? <span className="squelette dm-squelette-nom" aria-label={DEMANDES.nomEnCours} />}</span>
              <span className="dm-ligne-sujet">{sujetAffiche(l.sujet)}<EtiquettePerimetre perimetre={etiquetteSujet(l.sujet)} /></span>
              <time className="dm-ligne-quand" dateTime={l.recuLe.toISOString()} title={titreDate(l.recuSource, null)}>{dateAffichee(l.recuLe, l.recuSource, maintenant, null)}</time>
              <span className="dm-ligne-etat"><Marqueur famille={FAMILLE[marque]}>{SIMULE.marqueur[marque]}</Marqueur></span>
              <span className="dm-ligne-traitement" data-traitement>
                <span className="dm-traitement-service">{phraseParcours(p)}</span>
                {secondaire !== null && <span className="dm-traitement-equipe secondaire">{secondaire}</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
