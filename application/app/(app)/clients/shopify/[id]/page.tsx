// Fiche client Shopify (docs/application.md §3, lot L7b) : le CRM. Identité, adresses e-mail, téléphone et tags lus dans Shopify au moment
// de l'affichage ; commandes avec l'état Shopify et l'état Futurlog gardé en base ; dossiers SAV de TOUTES les adresses du client, joints
// par l'empreinte de chacune (un client, plusieurs adresses). L'URL ne porte que l'identifiant numérique ; nom, adresses et téléphone ne
// vivent que le temps du rendu, rien n'en est gardé.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { TableDossiers, Tags, formaterCentimes, formaterMontant, hrefCommande } from '../../../../../components/crm.tsx';
import { EnTete, EtatVide, Marqueur, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { activite, tauxSav } from '../../../../../lib/business.ts';
import { lireActiviteClient, lireFicheClient } from '../../../../../lib/lecture-directe.ts';
import { libellePalier, libelleRfm, statut } from '../../../../../lib/libelles.ts';
import type { DossierResume } from '../../../../../../store/vue-client.ts';
import type { FicheClientAffichee } from '../../../../../lib/lecture-directe.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../../../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../../../../../../store/etats-futurlog.ts';
import { clientParEmpreintes, estOuvert, lecteurSql } from '../../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Client Shopify · SAV Brow.X' };

const ID_CLIENT = /^[1-9]\d{0,19}$/;

function CelluleFuturlog({ ligne, depuis, maintenant }: { ligne: LigneEtatFuturlog | undefined; depuis: Date | null; maintenant: Date }) {
  if (ligne === undefined) return <Vide>{depuis === null ? 'rien gardé' : 'pas vue par le service'}</Vide>;
  const e = ligne.expeditions[0];
  const ancien = joursDepuis(ligne.vuLe, maintenant);
  return (
    <span className="rangee">
      <span>{e?.etat ?? 'état inconnu'}</span>
      <span className="code secondaire" title={`vu le ${dateParis(ligne.vuLe)}`}>{ancien === 0 ? 'vu aujourd\'hui' : `vu il y a ${ancien} j`}</span>
    </span>
  );
}

function Commandes({ f, futurlog, depuis, maintenant }: { f: FicheClientAffichee; futurlog: Map<string, LigneEtatFuturlog>; depuis: Date | null; maintenant: Date }) {
  const horsFenetre = f.commandesHorsFenetre > 0 && (
    <p className="secondaire marge-nulle" data-hors-fenetre={f.commandesHorsFenetre}>
      {f.commandesHorsFenetre} {f.commandesHorsFenetre > 1 ? 'commandes comptées' : 'commande comptée'} par Shopify sur ce client {f.commandesHorsFenetre > 1 ? 'ne sont pas rendues' : 'n\'est pas rendue'} par la lecture. L&apos;historique est incomplet, et une adresse qui ne figure que sur ces commandes n&apos;est pas jointe aux dossiers.
    </p>
  );
  if (f.commandes.length === 0) {
    return f.commandesHorsFenetre > 0 ? <>{horsFenetre}</> : <EtatVide variante="ligne">Aucune commande pour ce client.</EtatVide>;
  }
  return (
    <>
      <div className="tableau-cadre">
        <table className="empilable compacte">
          <caption className="masque">Commandes du client, les plus récentes d&apos;abord</caption>
          <thead><tr><th>Commande</th><th>Créée</th><th>Shopify</th><th>Remboursement</th><th>Retours</th><th>Futurlog</th></tr></thead>
          <tbody>
            {f.commandes.map((c) => (
              <tr key={c.numero} data-commande={c.numero}>
                <td data-libelle="Commande" data-rang="1"><Link href={hrefCommande(c.numero)} className="code fort">{c.numero}</Link></td>
                <td data-libelle="Créée" data-rang="1" className="code td-souple">{dateParis(new Date(c.creeeLe))}</td>
                <td data-libelle="Shopify" data-rang="1">{c.annuleeLe ? 'annulée' : <span title={c.statutExpedition}>{statut('expeditionShopify', c.statutExpedition).libelle}</span>}</td>
                <td data-libelle="Remboursement" data-rang="2">{c.remboursement ? 'oui' : 'non'}</td>
                <td data-libelle="Retours" data-rang="2" className="code">{c.statutsRetours.join(', ') || <Vide />}</td>
                <td data-libelle="Futurlog" data-rang="3"><CelluleFuturlog ligne={futurlog.get(c.numero)} depuis={depuis} maintenant={maintenant} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {horsFenetre}
      {f.commandesNonLues && <p className="secondaire marge-nulle">Les commandes plus anciennes ne sont pas lues : seules les {f.commandes.length} plus récentes sont affichées.</p>}
    </>
  );
}

// Activité du client (lot L17) : commandes légères lues en direct (totalPriceSet), segment RFM de Shopify, dossiers SAV de la base.
// Lecture à part : son échec ou sa lenteur ne cachent pas la fiche. La prochaine commande est une estimation, jamais une promesse.
const fmtDateCourte = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
const jours = (n: number): string => `${String(n).replace('.', ',')} jour${n >= 2 ? 's' : ''}`;

async function Activite({ id, dossiers, maintenant }: { id: string; dossiers: DossierResume[]; maintenant: Date }) {
  const lecture = await lireActiviteClient(process.env, id);
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  if (lecture.valeur === null) return <EtatVide variante="ligne">Aucun client Shopify ne porte cet identifiant.</EtatVide>;
  const { ventes: v, commandes, rfm, palier, partiel } = lecture.valeur;
  const a = activite(commandes, maintenant);
  const taux = tauxSav(dossiers.length, v.commandes);
  const devise = v.devise ?? 'EUR';
  const chronologie = [
    ...commandes.map((c) => ({ le: new Date(c.creeeLe), cle: `c${c.numero}`, genre: 'commande' as const, c })),
    ...dossiers.map((d) => ({ le: d.ouvertLe, cle: `d${d.id}`, genre: 'dossier' as const, d })),
  ].sort((x, y) => y.le.getTime() - x.le.getTime());
  return (
    <div className="pile" data-source="shopify" data-activite={id}>
      <div className="cartes cartes-mesure">
        <Mesure libelle="Commandes" valeur={v.commandes} mesure="commandes">{v.annulees > 0 ? `${v.annulees} annulée${v.annulees > 1 ? 's' : ''} non comptée${v.annulees > 1 ? 's' : ''}` : null}</Mesure>
        <Mesure libelle="Chiffre d'affaires" valeur={v.total === null ? null : formaterCentimes(v.total, devise)} mesure="ca">total des commandes</Mesure>
        <Mesure libelle="Panier moyen" valeur={v.panier === null ? null : formaterCentimes(v.panier, devise)} mesure="panier">par commande</Mesure>
        <Mesure libelle="Taux de SAV" valeur={taux === null ? null : `${String(taux).replace('.', ',')} %`} mesure="taux-sav">{`${dossiers.length} dossier${dossiers.length > 1 ? 's' : ''} pour ${v.commandes} commande${v.commandes > 1 ? 's' : ''}`}</Mesure>
      </div>
      <div className="carte">
        <dl className="paires-ligne">
          <div><dt>Cadence</dt><dd data-mesure="cadence">{a.cadenceJours === null ? <Vide>inconnue (moins de deux commandes)</Vide> : `une commande tous les ${jours(a.cadenceJours)} en moyenne`}</dd></div>
          <div><dt>Dernière</dt><dd data-mesure="jours-depuis">{a.joursDepuis === null ? <Vide>aucune commande</Vide> : a.joursDepuis === 0 ? 'aujourd\'hui' : `il y a ${jours(a.joursDepuis)}`}</dd></div>
          <div><dt>Prochaine</dt><dd data-mesure="prochaine">{a.prochaine === null ? <Vide>inconnue</Vide> : <span className="rangee rangee-serree"><span className="code">{fmtDateCourte.format(a.prochaine)}</span><span className="secondaire">estimation (dernière + cadence)</span></span>}</dd></div>
          <div><dt>Segment RFM</dt><dd data-mesure="rfm">{rfm === null ? <Vide>non calculé par Shopify</Vide> : <span title={rfm}>{libelleRfm(rfm)}</span>}{palier !== null && <span className="secondaire" title={palier}>, {libellePalier(palier)}</span>}</dd></div>
          <div><dt>Première</dt><dd className="code">{a.premiere === null ? <Vide>aucune</Vide> : fmtDateCourte.format(a.premiere)}</dd></div>
        </dl>
        {partiel && <p className="secondaire marge-nulle" data-partiel>Calculé sur les {commandes.length} commandes les plus récentes : les plus anciennes ne sont pas lues.</p>}
      </div>
      <section className="section" aria-labelledby="titre-chronologie">
        <div className="entete-section">
          <h3 id="titre-chronologie" className="display-sm">Chronologie</h3>
          <span className="secondaire">commandes et dossiers SAV, du plus récent au plus ancien</span>
        </div>
        {chronologie.length === 0 ? <EtatVide variante="ligne">Ni commande ni dossier.</EtatVide> : (
          <ol className="conversation chronologie carte" data-chronologie>
            {chronologie.map((e) => (
              <li key={e.cle} className="etape" data-noeud={e.genre === 'dossier' ? 'humain' : e.c.annuleeLe ? 'echec' : 'message'} data-element={e.cle}>
                <time className="heure" dateTime={e.le.toISOString()} title={dateParis(e.le)}>{fmtDateCourte.format(e.le)}</time>
                <span className="noeud" aria-hidden="true" />
                <div className="etape-corps">
                  {e.genre === 'commande' ? (
                    <span className="rangee rangee-serree">
                      <span className="secondaire">Commande</span>
                      <Link href={hrefCommande(e.c.numero)} className="code fort">{e.c.numero}</Link>
                      {e.c.total !== null && <span className="nombre">{formaterMontant(e.c.total.montant, e.c.total.devise)}</span>}
                      {e.c.annuleeLe && <Marqueur famille="etat-clos">annulée</Marqueur>}
                    </span>
                  ) : (
                    <span className="rangee rangee-serree">
                      <span className="secondaire">Dossier SAV</span>
                      <Link href={`/dossiers/${e.d.id}`} className="code fort">n°&nbsp;{e.d.id}</Link>
                      <span className="secondaire">{e.d.commandes.join(', ') || 'sans commande citée'}</span>
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Mesure({ libelle, valeur, mesure, children }: { libelle: string; valeur: string | number | null; mesure: string; children?: string | null }) {
  return (
    <div className="carte carte-synthese" data-carte={mesure}>
      <p className="carte-libelle">{libelle}</p>
      <span className="valeur" data-mesure={mesure}>{valeur ?? <Vide>inconnu</Vide>}</span>
      {children && <span className="secondaire">{children}</span>}
    </div>
  );
}

// En-tête tant que le nom n'est pas lu (ou si Shopify ne répond pas) : même fil d'Ariane, l'identifiant à la place du nom.
function TeteAttente({ id }: { id: string }) {
  return <EnTete ariane={[{ href: '/clients', libelle: 'Clients' }]} titre={<>Client Shopify <span className="code">{id}</span></>} courant={`Client Shopify ${id}`} />;
}

async function Fiche({ id }: { id: string }) {
  const lecture = await lireFicheClient(process.env, id);
  if (lecture.etat !== 'ok') return <><TeteAttente id={id} /><SourceIndisponible source="Shopify" lecture={lecture} /></>;
  const f = lecture.valeur;
  if (f === null) return <><TeteAttente id={id} /><EtatVide action={<Link href="/clients">Voir les clients</Link>}>Aucun client Shopify ne porte cet identifiant.</EtatVide></>;
  const maintenant = new Date();
  const db = base().db;
  const [dossiers, etats] = await Promise.all([
    clientParEmpreintes(lecteurSql(db), f.empreintes),
    etatsFuturlogDe(db, f.commandes.map((c) => c.numero)),
  ]);
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  const futurlog = new Map(etats.lignes.map((l) => [l.commande, l]));
  const c = f.client;
  return (
    <>
      <EnTete
        ariane={[{ href: '/clients', libelle: 'Clients' }]}
        titre={<span className="coupe">{c.nom ?? 'Client sans nom'}</span>}
        courant={c.nom ?? 'Client sans nom'}
        marqueurs={<>
          <span className="code secondaire" title="Identifiant Shopify">{c.id}</span>
          <Marqueur famille={ouverts.length > 0 ? 'etat-envoi' : 'etat-clos'}>{ouverts.length} dossier{ouverts.length > 1 ? 's' : ''} ouvert{ouverts.length > 1 ? 's' : ''}</Marqueur>
        </>}
      />

      <Section titre="Identité" id="titre-identite" action={<span className="secondaire">lu en direct</span>}>
        <div className="carte" data-source="shopify">
          <dl className="paires-ligne">
            <div><dt>Commandes</dt><dd>{c.commandes ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Dépensé</dt><dd>{c.depense === null ? <Vide>inconnu</Vide> : formaterMontant(c.depense.montant, c.depense.devise)}</dd></div>
            <div><dt>Dossiers SAV</dt><dd>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}, {clos.length} clos</dd></div>
            <div>
              <dt>{f.emails.length > 1 ? 'Adresses e-mail' : 'Adresse e-mail'}</dt>
              <dd>
                {f.emails.length === 0 ? <Vide>aucune</Vide> : (
                  <ul className="adresses">
                    {f.emails.map((e, i) => <li key={e} className="code" data-adresse={i}>{e}</li>)}
                  </ul>
                )}
              </dd>
            </div>
            <div><dt>Téléphone</dt><dd className="code">{f.telephone ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Tags</dt><dd><Tags tags={c.tags} /></dd></div>
            <div><dt>Client depuis</dt><dd className="code">{c.creeLe === null ? <Vide>inconnu</Vide> : dateParis(new Date(c.creeLe))}</dd></div>
          </dl>
          {f.empreintes.length > 1 && <span className="secondaire">Les dossiers de ces {f.empreintes.length} adresses sont réunis ci-dessous.</span>}
        </div>
      </Section>

      <Section titre="Activité" id="titre-activite" action={<span className="secondaire">Shopify en direct, chiffres sur les commandes non annulées</span>}>
        <Suspense fallback={<Squelette lignes={3} libelle="Lecture de l'activité du client" />}><Activite id={c.id} dossiers={dossiers} maintenant={maintenant} /></Suspense>
      </Section>

      <Section titre="Commandes" id="titre-commandes" action={<span className="secondaire">Shopify en direct, Futurlog vu par le passage</span>}>
        <Commandes f={f} futurlog={futurlog} depuis={etats.depuis} maintenant={maintenant} />
      </Section>
      <Section titre="Dossiers SAV ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <EtatVide variante="ligne">Aucun dossier ouvert.</EtatVide> : <TableDossiers dossiers={ouverts} maintenant={maintenant} legende="Dossiers SAV ouverts du client" />}
      </Section>
      <Section titre="Dossiers SAV clos" id="titre-clos">
        {clos.length === 0 ? <EtatVide variante="ligne">Aucun dossier clos.</EtatVide> : <TableDossiers dossiers={clos} maintenant={maintenant} legende="Dossiers SAV clos du client" />}
      </Section>
    </>
  );
}

export default async function ClientShopify({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!ID_CLIENT.test(id)) notFound();
  return (
    <Suspense fallback={<><TeteAttente id={id} /><Squelette lignes={6} libelle="Lecture de la fiche client Shopify" /></>}>
      <Fiche id={id} />
    </Suspense>
  );
}
