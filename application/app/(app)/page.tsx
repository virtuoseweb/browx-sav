// Aujourd'hui (lot U3, docs/ux-equipe.md §3.1) : premier écran de l'équipe, rendu par components/aujourdhui.tsx (ce qui attend une réponse,
// ce que le service a fait sans vous, ventes et colis immobiles). Le rôle est lu une fois (lib/role.ts) et passé à chaque élément partagé.
// Administration : le même écran, puis ses « Détails techniques » (l'ancien tableau de bord, phase 5 : quatre cartes de mesure et les derniers
// passages), rendus côté serveur pour elle seule ; l'équipe n'en reçoit rien, même replié. Pas de loading.tsx : posé ici, il envelopperait toutes
// les pages de (app) et un notFound() de détail répondrait 200 ; les Suspense de la page montrent le titre et des squelettes à sa forme.
import Link from 'next/link';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { auth } from '../../auth.ts';
import { Aujourdhui } from '../../components/aujourdhui.tsx';
import { ReglagesEcran } from '../../components/reglages-ecran.tsx';
import { base } from '../../lib/base.ts';
import { prenomDe } from '../../lib/aujourdhui.ts';
import { roleCourant } from '../../lib/role.ts';
import { NAVIGATION } from '../../lib/vocabulaire-equipe.ts';
import '../../components/aujourdhui.css';
import {
  EtatVide, Marqueur, ModeMarqueur, SqueletteCartes, SqueletteTableau, StatutPassageMarqueur, Vide, dateParis,
} from '../../lib/affichage.tsx';
import { libelleReponse } from '../../lib/libelles.ts';
import {
  dossiersOuverts, jourDeParis, requeteComptesAlertes, requeteComptesEnvois, requeteComptesExceptions, requeteDecisionsParRoute, requetePassages,
  requetePassagesEntre,
} from '../../../store/tableau.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${NAVIGATION.aujourdhui} · SAV Brow.X` };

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
              <StatutPassageMarqueur statut={dernier.statut} /><ModeMarqueur mode={dernier.mode} comptes={dernier.comptes} />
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
            <Link href="/exceptions?periode=7j">Exceptions à traiter sur 7 jours</Link>
            <span className="nombre" data-mesure="exceptions-7j">{nbExceptions}</span>
          </li>
          {urgentes > 0 && <li><Marqueur famille="etat-echec">dont {urgentes} urgente{s(urgentes)}</Marqueur></li>}
          <li>
            <Link href="/alertes">Alertes non acquittées</Link>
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
              <td data-libelle="Mode" className="tp-etat"><ModeMarqueur mode={p.mode} comptes={p.comptes} /></td>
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

// Détails techniques de l'administration : l'ancien tableau de bord, replié (docs/design.md) : l'équipe partage ce compte et n'en a pas l'usage.
function DetailsTechniques() {
  return (
    <details className="dm-details" data-details-techniques>
      <summary className="dm-details-resume"><span className="fort">Détails techniques</span><span className="secondaire">synthèse et derniers passages</span></summary>
      <div className="dm-details-corps">
        <Suspense fallback={<SqueletteCartes />}>
          <Synthese />
        </Suspense>
        <div className="entete-section">
          <h2 id="titre-passages" className="carte-libelle">Derniers passages</h2>
          <Link href="/passages">Tous les passages</Link>
        </div>
        <Suspense fallback={<SqueletteTableau />}>
          <DerniersPassages />
        </Suspense>
      </div>
    </details>
  );
}

export default async function PageAujourdhui({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [role, session, sp] = await Promise.all([roleCourant(), auth(), searchParams]);
  // Le layout renvoie déjà vers /connexion hors liste ; null ici ne montre que l'écran de l'équipe, jamais les détails.
  const r = role ?? 'equipe';
  return (
    <>
      <Aujourdhui role={r} prenom={prenomDe(session?.user?.name)} maintenant={new Date()} recents={sp.ordre === 'recents'} reglages={<ReglagesEcran ecran="aujourdhui" q={sp} />} />
      {r === 'admin' && <DetailsTechniques />}
    </>
  );
}
