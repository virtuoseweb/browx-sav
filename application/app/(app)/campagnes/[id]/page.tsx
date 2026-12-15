// Une campagne SAV (lot L9) : type, auteur, critères, cibles avec leur issue et le lien vers chaque dossier. Une campagne `message`
// interrompue se reprend ici (texte ressaisi, vérifié contre l'empreinte par le serveur), par l'administration seulement.
// Lot L12 : pour une campagne `message`, l'issue d'une cible est le sort de son message (sa ligne envois_manuels), et « terminée » ne s'affiche que
// quand aucun de ses messages n'attend encore son envoi.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { NOM_CAMPAGNES } from '../../../../lib/noms-ecrans.ts';
import { ID_CAMPAGNE } from '../../../../lib/campagnes.ts';
import { EnTete, Marqueur, Section, StatutMarqueur, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { LIBELLE_ROUTE, TYPE_CAMPAGNE, issueCampagne, issueReclamationCampagne, libelleFlux, libelleMotif, statutCampagneAffiche } from '../../../../lib/libelles.ts';
import type { ReactNode } from 'react';
import { Issues } from '../issues.tsx';
import { REPRISE_EN_COURS_MS, issueSuivie, messagesEnAttente, requeteCampagne, requeteCiblesDe, requeteManuelsDeLaCampagne, suiviDesMessages } from '../../../../../store/campagnes.ts';
import { reclamationsParFil, requeteReclamationsDeLaCampagne } from '../../../../../store/campagnes-reclamations.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { ReprendreCampagne } from '../campagne-client.tsx';
import { reprendreRelance } from '../commandes-campagne.ts';
import '../campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campagne · SAV Brow.X' };

const CODE = /^[a-z0-9_]{1,60}$/;

// Critères de la sélection en clair (flux, état, dates…) ; le code de chaque clé en infobulle.
const NOMS_CRITERES: Record<string, string> = {
  flux: 'Flux', etat: 'État', route: 'Dernière route', motif: 'Dernier motif', exception: 'En exception', commande: 'Commande citée', du: 'Activité du', au: 'au',
};
function valeurCritere(cle: string, v: string): ReactNode {
  if (cle === 'flux') return libelleFlux(v);
  if (cle === 'route' && Object.hasOwn(LIBELLE_ROUTE, v)) return LIBELLE_ROUTE[v as keyof typeof LIBELLE_ROUTE];
  if (cle === 'motif') return libelleMotif(v) ?? <span className="code">{v}</span>;
  return <span className="code">{v}</span>;
}
function Criteres({ criteres }: { criteres: [string, unknown][] }) {
  return (
    <span className="rangee">
      {criteres.map(([k, v]) => (
        <span key={k} title={`${k} = ${String(v)}`}>
          <span className="secondaire">{NOMS_CRITERES[k] ?? k}</span>&nbsp;: {valeurCritere(k, String(v))}
        </span>
      ))}
    </span>
  );
}

export default async function Campagne({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const { id: brut } = await params;
  const q = await searchParams;
  const relance = typeof q.relance === 'string' && CODE.test(q.relance) ? q.relance : null;
  const refusRelance = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  if (!ID_CAMPAGNE.test(brut)) notFound();
  const id = Number(brut);
  const { db } = base();
  const [[c], cibles, manuels, lignesReclamation] = await Promise.all([
    requeteCampagne(db, id), requeteCiblesDe(db, id), requeteManuelsDeLaCampagne(db, id), requeteReclamationsDeLaCampagne(db, id),
  ]);
  if (c === undefined) notFound();
  // Voie B (migration 0091) : réclamation Futurlog de chaque cible d'une campagne `message` à case cochée ; sans intention encore : « réclamation à ouvrir ».
  const reclamations = reclamationsParFil(lignesReclamation);
  const suivi = suiviDesMessages(manuels);
  const issueDe = (x: { filId: string; issue: string | null }): string | null => issueSuivie(c.type, x.issue, suivi.get(x.filId));
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) ?? 'equipe';
  const maintenant = Date.now();
  // Restantes : sans issue, ou `en_cours` depuis plus de 2 minutes (onglet fermé en route) ; la prise reste atomique côté serveur.
  const restantes = cibles.filter((x) => x.issue === null || (x.issue === 'en_cours' && maintenant - x.majLe.getTime() > REPRISE_EN_COURS_MS)).map((x) => x.filId);
  const criteres = Object.entries((c.criteres ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null);
  const sansIssue = cibles.filter((x) => x.issue === null).length;
  const issues: Record<string, number> = {};
  for (const x of cibles) issues[issueDe(x) ?? 'a_traiter'] = (issues[issueDe(x) ?? 'a_traiter'] ?? 0) + 1;
  return (
    <>
      <EnTete
        ariane={[{ href: '/campagnes', libelle: NOM_CAMPAGNES }]}
        titre={`Campagne n°\u00a0${c.id}`}
        marqueurs={<StatutMarqueur s={statutCampagneAffiche(c.statut, messagesEnAttente(suivi))} />}
      />
      <dl className="paires-ligne carte" aria-label="Campagne">
        <div><dt>Type</dt><dd title={c.type}>{TYPE_CAMPAGNE[c.type]}</dd></div>
        <div><dt>Auteur</dt><dd className="code coupe">{c.auteur}</dd></div>
        <div><dt>Créée le</dt><dd className="code">{dateParis(c.creeLe)}</dd></div>
        <div><dt>Cibles</dt><dd>{c.nbCibles}</dd></div>
        <div><dt>Critères</dt><dd>{criteres.length === 0 ? <Vide /> : <Criteres criteres={criteres} />}</dd></div>
        <div><dt>Issues</dt><dd><Issues issues={issues} /></dd></div>
        {c.reclamationF1 && <div><dt>Réclamation Futurlog</dt><dd>ouverte aussi pour chaque commande</dd></div>}
      </dl>

      {c.type === 'message' && c.statut === 'en_cours' && restantes.length > 0 && (
        <Section titre="Reprendre" id="titre-reprendre">
          {role === 'admin'
            ? <ReprendreCampagne id={c.id} restantes={restantes} />
            : <p className="secondaire marge-nulle">Reprise réservée aux adresses d&apos;administration.</p>}
        </Section>
      )}

      {c.type === 'relance' && c.statut === 'en_cours' && sansIssue > 0 && (
        <Section titre="Relancer l'analyse" id="titre-relancer">
          <p className="secondaire marge-nulle">
            {sansIssue} cible{sansIssue > 1 ? 's' : ''} sans issue (lancement incertain ou refusé, verrou tenu, lecture Gmail en échec passager). Le passage
            « campagne » les relit seules et refait tous les contrôles avant de décider.
          </p>
          {relance !== null && <p className="secondaire marge-nulle" role="status" data-relance={relance}>Lancement : <span className="code">{relance}</span>.</p>}
          {refusRelance !== null && <p className="cp-alerte" role="alert" data-refus={refusRelance}>Refusé : <span className="code">{refusRelance}</span>.</p>}
          {role === 'admin'
            ? (
              <form action={reprendreRelance} data-relancer={c.id}>
                <input type="hidden" name="campagne" value={c.id} />
                <button type="submit" className="bouton bouton-principal">Relancer l&apos;analyse</button>
              </form>
            )
            : <p className="secondaire marge-nulle">Relance réservée aux adresses d&apos;administration.</p>}
        </Section>
      )}

      <Section titre="Cibles" id="titre-cibles">
        <div className="tableau-cadre">
          <table className="empilable compacte">
            <caption className="masque">Cibles de la campagne et leur issue</caption>
            <thead><tr><th>Dossier</th><th>Fil</th><th>Issue</th>{c.reclamationF1 && <th>Réclamation</th>}<th>Mise à jour</th></tr></thead>
            <tbody>
              {cibles.map((x) => (
                <tr key={x.filId} data-fil={x.filId} data-issue={issueDe(x) ?? 'a_traiter'}>
                  <td data-libelle="Dossier" data-rang="1" className="td-court"><Link href={`/dossiers/${x.dossierId}`} className="code fort">n°&nbsp;{x.dossierId}</Link></td>
                  <td data-libelle="Fil" data-rang="2" className="code">{x.filId}</td>
                  <td data-libelle="Issue" data-rang="1" className="td-souple"><Marqueur famille={issueCampagne(issueDe(x)).famille} titre={issueDe(x) ?? 'a_traiter'}>{issueCampagne(issueDe(x)).libelle}</Marqueur></td>
                  {c.reclamationF1 && (
                    <td data-libelle="Réclamation" data-rang="1" className="td-souple" data-reclamation={reclamations.get(x.filId) ?? 'a_faire'}>
                      <Marqueur famille={issueReclamationCampagne(reclamations.get(x.filId) ?? null).famille} titre={reclamations.get(x.filId) ?? 'a_faire'}>
                        {issueReclamationCampagne(reclamations.get(x.filId) ?? null).libelle}
                      </Marqueur>
                    </td>
                  )}
                  <td data-libelle="Mise à jour" data-rang="1" className="code">{dateParis(x.majLe)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
