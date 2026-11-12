// Tableau de bord (phase 5) : rendu serveur, base seule, lectures de store/tableau.ts. Quatre cartes de mesure (docs/design.md §7 : le
// nombre d'abord, le libellé au-dessus en body-sm) : passages, décisions du jour, à traiter, envois ; puis les derniers passages. L'état
// des réglages est dans la barre du haut (components/etat-service.tsx). Pas de loading.tsx : posé ici, il envelopperait toutes les pages
// de (app) et un notFound() de détail répondrait 200 ; les Suspense de la page montrent le titre et des squelettes à sa forme.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { base } from '../../lib/base.ts';
import {
  EnTete, EtatVide, Marqueur, ModeMarqueur, SqueletteCartes, SqueletteTableau, StatutPassageMarqueur, Vide, dateParis,
} from '../../lib/affichage.tsx';
import { libelleReponse } from '../../lib/libelles.ts';
import {
  dossiersOuverts, jourDeParis, requeteComptesAlertes, requeteComptesEnvois, requeteComptesExceptions, requeteDecisionsParRoute, requetePassages,
  requetePassagesEntre,
} from '../../../store/tableau.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tableau de bord · SAV Brow.X' };

const NB_PASSAGES = 10;
const JOUR_MS = 86_400_000;
const s = (n: number) => (n > 1 ? 's' : '');

function Carte({ titre, valeur, children, mesure }: { titre: string; valeur: ReactNode; children?: ReactNode; mesure: string }) {
  return (
    <div className="carte carte-synthese" data-carte={mesure}>
      <p className="carte-libelle">{titre}</p>
      <span className="valeur" data-mesure={mesure}>{valeur}</span>
      {children}
    </div>
  );
}

async function Synthese() {
  const { db } = base();
  const maintenant = new Date();
  const { debut, fin } = jourDeParis(maintenant);
  const depuis7 = new Date(maintenant.getTime() - 7 * JOUR_MS);
  // Une connexion (lib/base.ts) : les lectures passent l'une après l'autre, Promise.all n'y change rien mais garde le code court.
  const [duJour, [dernier], parRoute, [exceptions], [envoisLus], [alertesLues], ouverts] = await Promise.all([
    requetePassagesEntre(db, debut, fin, true), requetePassages(db, null, 1, true), requeteDecisionsParRoute(db, debut, fin), requeteComptesExceptions(db, depuis7),
    requeteComptesEnvois(db, debut, fin), requeteComptesAlertes(db), dossiersOuverts(db, maintenant),
  ]);
  const decisionsDuJour = parRoute.reduce((t, x) => t + x.n, 0);
  const parStatut = (st: string) => duJour.filter((p) => p.statut === st).length;
  const nbExceptions = exceptions?.total ?? 0;
  const urgentes = exceptions?.urgentes ?? 0;
  const alertes = alertesLues?.nonAcquittees ?? 0;
  const planifies = envoisLus?.planifies ?? 0;
  const partis = envoisLus?.partis ?? 0;
  return (
    <section className="cartes cartes-mesure" aria-label="Synthèse">
      <Carte titre="Passages du jour" valeur={duJour.length} mesure="passages-du-jour">
        <span className="secondaire">{parStatut('reussi')} réussi{s(parStatut('reussi'))}, {parStatut('echec')} en échec, {parStatut('en_cours')} en cours</span>
        {dernier
          ? (
            <span className="rangee" data-mesure="dernier-passage">
              <Link href={`/passages/${dernier.id}`}>Dernier : {dateParis(dernier.debut)}</Link>
              <StatutPassageMarqueur statut={dernier.statut} /><ModeMarqueur mode={dernier.mode} />
            </span>
          )
          : <Vide>aucun passage</Vide>}
      </Carte>
      <Carte titre="Décisions du jour" valeur={decisionsDuJour} mesure="decisions-du-jour">
        {parRoute.length > 0
          ? (
            <ul className="liste-comptes">
              {parRoute.map((x) => (
                <li key={x.route}><Link href={`/file?periode=jour&route=${x.route}`} title={x.route}>{libelleReponse(x.route, null)}</Link><span className="nombre">{x.n}</span></li>
              ))}
            </ul>
          )
          : <Vide>aucune décision aujourd&apos;hui</Vide>}
      </Carte>
      <Carte titre="À traiter" valeur={nbExceptions + alertes} mesure="a-traiter">
        <ul className="liste-comptes">
          <li>
            <Link href="/exceptions?periode=7j">Exceptions sur 7 jours</Link>
            <span className="nombre" data-mesure="exceptions-7j">{nbExceptions}</span>
          </li>
          {urgentes > 0 && <li><Marqueur famille="etat-echec">dont {urgentes} urgente{s(urgentes)}</Marqueur></li>}
          <li>
            <Link href="/alertes?etat=non_acquittees">Alertes non acquittées</Link>
            <span className="nombre" data-mesure="alertes-non-acquittees">{alertes}</span>
          </li>
          {/* Hors du total : un dossier ouvert n'est pas une exception, il attend la cliente ou le passage. */}
          <li className="liste-comptes-separee">
            <Link href="/dossiers?etat=ouverts">Dossiers ouverts</Link>
            <span className="nombre" data-mesure="dossiers-ouverts">{ouverts}</span>
          </li>
        </ul>
      </Carte>
      <Carte titre="Envois planifiés" valeur={planifies} mesure="envois">
        <span className="secondaire">{partis} parti{s(partis)} aujourd&apos;hui</span>
      </Carte>
    </section>
  );
}

// Comptes principaux du passage (jobs/passage.ts) ; absents : 0.
const compte = (c: Record<string, number> | null, cle: string): number => c?.[cle] ?? 0;

async function DerniersPassages() {
  const passages = await requetePassages(base().db, null, NB_PASSAGES);
  if (passages.length === 0) return <EtatVide variante="ligne">Aucun passage enregistré.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable tableau-passages">
        <caption className="masque">Derniers passages</caption>
        <thead>
          <tr>
            <th>N°</th><th>Début</th><th>Statut</th><th>Mode</th><th>Origine</th>
            <th className="nombre">Fils listés</th><th className="nombre">Décisions</th><th className="nombre">Exceptions</th><th className="nombre">Erreurs de lecture</th><th>Erreur</th>
          </tr>
        </thead>
        <tbody>
          {passages.map((p) => (
            <tr key={p.id} data-passage={p.id}>
              <td data-libelle="N°" className="tp-num"><Link href={`/passages/${p.id}`} className="code">n°&nbsp;{p.id}</Link></td>
              <td data-libelle="Début" className="code tp-debut">{dateParis(p.debut)}</td>
              <td data-libelle="Statut" className="tp-etat"><StatutPassageMarqueur statut={p.statut} /></td>
              <td data-libelle="Mode" className="tp-etat"><ModeMarqueur mode={p.mode} /></td>
              <td data-libelle="Origine" className="secondaire tp-origine">{p.comptes?.manuels_seulement || p.comptes?.fil_seulement || p.comptes?.campagne_seulement ? 'application' : p.planifie ? 'planifié' : 'manuel'}</td>
              <td data-libelle="Fils listés" className="nombre tp-compte">{compte(p.comptes, 'fils_listes')}</td>
              <td data-libelle="Décisions" className="nombre tp-compte">{compte(p.comptes, 'decisions')}</td>
              <td data-libelle="Exceptions" className="nombre tp-compte">{compte(p.comptes, 'aujourdhui_exception')}</td>
              <td data-libelle="Erreurs de lecture" className="nombre tp-compte">{compte(p.comptes, 'erreur_lecture')}</td>
              <td data-libelle="Erreur" className="tp-erreur">{p.erreur ? <span className="code">{p.erreur}</span> : <Vide>aucune</Vide>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TableauDeBord() {
  return (
    <>
      <EnTete titre="Tableau de bord" phrase="Passages, décisions, exceptions, envois et alertes du service, lus en base." />
      <Suspense fallback={<SqueletteCartes />}>
        <Synthese />
      </Suspense>
      <section className="section" aria-labelledby="titre-passages">
        <div className="entete-section">
          <h2 id="titre-passages" className="display-sm">Derniers passages</h2>
          <Link href="/passages">Tous les passages</Link>
        </div>
        <Suspense fallback={<SqueletteTableau />}>
          <DerniersPassages />
        </Suspense>
      </section>
    </>
  );
}
