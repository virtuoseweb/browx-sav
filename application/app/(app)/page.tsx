// Tableau de bord (phase 5) : rendu serveur, base seule, lectures de store/tableau.ts. Trois parties en flux (Suspense) : la synthèse du
// jour, les réglages en lecture, les derniers passages ; la coquille et le titre s'affichent sans attendre la base.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { base } from '../../lib/base.ts';
import { EnTete, EtatVide, Marqueur, ModeMarqueur, Squelette, StatutPassageMarqueur, dateParis } from '../../lib/affichage.tsx';
import type { Famille } from '../../lib/affichage.tsx';
import {
  dossiersOuverts, jourDeParis, reglages, requeteComptesAlertes, requeteComptesEnvois, requeteComptesExceptions, requeteDecisionsParRoute,
  requetePassages, requetePassagesEntre,
} from '../../../store/tableau.ts';
import type { Lu } from '../../../store/tableau.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tableau de bord · SAV Brow.X' };

const NB_PASSAGES = 10;
const JOUR_MS = 86_400_000;

function Carte({ titre, valeur, children, mesure }: { titre: string; valeur: ReactNode; children?: ReactNode; mesure: string }) {
  return (
    <div className="carte carte-synthese">
      <h3 className="display-sm">{titre}</h3>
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
  const decisionsDuJour = parRoute.reduce((s, x) => s + x.n, 0);
  const parStatut = (s: string) => duJour.filter((p) => p.statut === s).length;
  return (
    <section className="cartes" aria-label="Synthèse">
      <Carte titre="Passages du jour" valeur={duJour.length} mesure="passages-du-jour">
        <span className="secondaire">{parStatut('reussi')} réussi{parStatut('reussi') > 1 ? 's' : ''}, {parStatut('echec')} en échec, {parStatut('en_cours')} en cours</span>
      </Carte>
      <Carte titre="Dernier passage" valeur={dernier ? dateParis(dernier.debut) : 'aucun'} mesure="dernier-passage">
        {dernier && (
          <span className="rangee">
            <StatutPassageMarqueur statut={dernier.statut} /><ModeMarqueur mode={dernier.mode} />
            <Link href={`/passages/${dernier.id}`} className="code">#{dernier.id}</Link>
          </span>
        )}
      </Carte>
      <Carte titre="Décisions du jour" valeur={decisionsDuJour} mesure="decisions-du-jour">
        {parRoute.length > 0 && (
          <ul className="liste-comptes">
            {parRoute.map((x) => <li key={x.route}><Link href={`/file?periode=jour&route=${x.route}`} className="code">{x.route}</Link><span className="nombre">{x.n}</span></li>)}
          </ul>
        )}
      </Carte>
      <Carte titre="Exceptions, 7 jours" valeur={exceptions?.total ?? 0} mesure="exceptions-7j">
        <span className="rangee">
          <Marqueur famille={(exceptions?.urgentes ?? 0) > 0 ? 'etat-echec' : 'etat-clos'}>dont {exceptions?.urgentes ?? 0} urgente{(exceptions?.urgentes ?? 0) > 1 ? 's' : ''}</Marqueur>
          <Link href="/exceptions?periode=7j">Voir les exceptions</Link>
        </span>
      </Carte>
      <Carte titre="Envois" valeur={`${envoisLus?.planifies ?? 0} planifié${(envoisLus?.planifies ?? 0) > 1 ? 's' : ''}`} mesure="envois">
        <span className="secondaire">{envoisLus?.partis ?? 0} parti{(envoisLus?.partis ?? 0) > 1 ? 's' : ''} aujourd&apos;hui</span>
      </Carte>
      <Carte titre="Alertes non acquittées" valeur={alertesLues?.nonAcquittees ?? 0} mesure="alertes-non-acquittees">
        <Link href="/alertes?etat=non_acquittees">Voir les alertes</Link>
      </Carte>
      <Carte titre="Dossiers ouverts" valeur={ouverts} mesure="dossiers-ouverts">
        <span className="secondaire">sans message depuis moins de 30 jours</span>
      </Carte>
    </section>
  );
}

// Valeur lue par le moteur, ou « illisible » avec son message (le moteur refuserait d'écrire) : jamais une position supposée.
function Reglage<T>({ libelle, lu, rendu }: { libelle: string; lu: Lu<T>; rendu: (v: T) => { texte: string; famille: Famille } }) {
  const r = 'valeur' in lu ? rendu(lu.valeur) : { texte: `illisible (${lu.illisible})`, famille: 'etat-echec' as const };
  return (
    <div className="reglage">
      <dt>{libelle}</dt>
      <dd><Marqueur famille={r.famille}>{r.texte}</Marqueur></dd>
    </div>
  );
}

async function Reglages() {
  const r = await reglages(base().db);
  return (
    <section className="carte carte-synthese" aria-labelledby="titre-reglages" data-mesure="reglages">
      <h2 id="titre-reglages" className="display-sm">Réglages</h2>
      <p className="secondaire marge-nulle">En lecture : un réglage absent vaut la position sûre (aucun arrêt, envoi coupé, flux en ombre, disjoncteur fermé).</p>
      <dl className="reglages">
        <Reglage libelle="Interrupteur d'arrêt" lu={r.arret} rendu={(v) => (v ? { texte: 'arrêt demandé', famille: 'etat-echec' } : { texte: 'aucun arrêt', famille: 'etat-envoi' })} />
        <Reglage libelle="Envoi réel (envoi_actif)" lu={r.envoiActif} rendu={(v) => (v ? { texte: 'actif', famille: 'etat-envoi' } : { texte: 'coupé', famille: 'etat-ombre' })} />
        <Reglage libelle="Plafond d'envois par passage" lu={r.plafond} rendu={(v) => ({ texte: String(v), famille: 'etat-ombre' })} />
        <Reglage libelle="Mode des passages planifiés" lu={r.modeCron} rendu={(v) => ({ texte: v, famille: v === 'ombre' ? 'etat-ombre' : v === 'brouillon' ? 'etat-brouillon' : 'etat-envoi' })} />
      </dl>
      <div className="tableau-cadre">
        <table className="empilable">
          <caption className="masque">Mode et disjoncteur par flux</caption>
          <thead><tr><th>Flux</th><th>Mode</th><th>Disjoncteur</th></tr></thead>
          <tbody>
            {r.flux.map((f) => (
              <tr key={f.flux} data-flux={f.flux}>
                <td data-libelle="Flux" className="code">{f.flux}</td>
                <td data-libelle="Mode">
                  {'valeur' in f.mode ? <ModeMarqueur mode={f.mode.valeur} /> : <Marqueur famille="etat-echec">illisible ({f.mode.illisible})</Marqueur>}
                </td>
                <td data-libelle="Disjoncteur">
                  {'valeur' in f.disjoncteur
                    ? <Marqueur famille={f.disjoncteur.valeur === 'ouvert' ? 'etat-echec' : 'etat-envoi'}>{f.disjoncteur.valeur === 'ouvert' ? 'ouvert' : 'fermé'}</Marqueur>
                    : <Marqueur famille="etat-echec">illisible ({f.disjoncteur.illisible})</Marqueur>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Comptes principaux du passage (jobs/passage.ts) ; absents : 0.
const compte = (c: Record<string, number> | null, cle: string): number => c?.[cle] ?? 0;

async function DerniersPassages() {
  const passages = await requetePassages(base().db, null, NB_PASSAGES);
  if (passages.length === 0) return <EtatVide>Aucun passage enregistré.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable">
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
              <td data-libelle="N°"><Link href={`/passages/${p.id}`} className="code">#{p.id}</Link></td>
              <td data-libelle="Début" className="code">{dateParis(p.debut)}</td>
              <td data-libelle="Statut"><StatutPassageMarqueur statut={p.statut} /></td>
              <td data-libelle="Mode"><ModeMarqueur mode={p.mode} /></td>
              <td data-libelle="Origine" className="secondaire">{p.comptes?.manuels_seulement || p.comptes?.fil_seulement ? 'application' : p.planifie ? 'planifié' : 'manuel'}</td>
              <td data-libelle="Fils listés" className="nombre">{compte(p.comptes, 'fils_listes')}</td>
              <td data-libelle="Décisions" className="nombre">{compte(p.comptes, 'decisions')}</td>
              <td data-libelle="Exceptions" className="nombre">{compte(p.comptes, 'aujourdhui_exception')}</td>
              <td data-libelle="Erreurs de lecture" className="nombre">{compte(p.comptes, 'erreur_lecture')}</td>
              <td data-libelle="Erreur" className="code">{p.erreur ?? ''}</td>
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
      <Suspense fallback={<Squelette lignes={2} hauteur={120} />}>
        <Synthese />
      </Suspense>
      <Suspense fallback={<Squelette lignes={1} hauteur={280} />}>
        <Reglages />
      </Suspense>
      <section className="section" aria-labelledby="titre-passages">
        <div className="entete-section">
          <h2 id="titre-passages" className="display-sm">Derniers passages</h2>
          <Link href="/passages">Tous les passages</Link>
        </div>
        <Suspense fallback={<Squelette />}>
          <DerniersPassages />
        </Suspense>
      </section>
    </>
  );
}
