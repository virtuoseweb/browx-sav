// Fiche cliente (docs/ux-equipe.md §3.5, lot U5 ; à l'origine docs/application.md §3, lots L7b et L17). Qui elle est, ce qu'elle achète, ses
// demandes, son rythme d'achat et ses commandes, d'un coup d'œil. Identité, adresses, téléphone et tags lus dans Shopify au moment de
// l'affichage ; commandes légères (montants, rythme) lues à côté ; demandes de TOUTES ses adresses, jointes par l'empreinte de chacune ; état
// Futurlog gardé en base. L'URL ne porte que l'identifiant numérique ; nom, adresses et téléphone ne vivent que le temps du rendu.
//
// Deux lectures Shopify lancées ensemble : la fiche (identité, commandes) attendue pour l'en-tête ; l'activité (montants, rythme, RFM) dans
// ses propres frontières Suspense, pour que sa lenteur ou son échec ne cachent ni l'en-tête, ni les demandes, ni la liste des commandes.
//
// Rôle equipe : aucun identifiant, aucune empreinte, aucun code. Rôle admin : la même vue, puis « Détails techniques » (identifiant, tags,
// mesures, cadence exacte, segment RFM, chronologie, commandes avec retours et remboursement, dossiers avec décisions, envois et tickets).
import { SuiviCliente } from '../../../../../components/suivi-cliente.tsx';
import { MarquesMarketing } from '../../../../../components/marques-marketing.tsx';
import { marquesMarketing } from '../../../../../lib/marketing.ts';
import { quand } from '../../../../../lib/demandes.ts';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import {
  CommandesCliente, EnTeteEquipe, FriseAchats, ListeDemandes, statutDemande, demandeNonReglee, ProduitsAchetes, TableDossiers, Tags, formaterCentimes, formaterMontant, LienCommande,
} from '../../../../../components/crm.tsx';
import { EtatVide, Marqueur, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../../lib/affichage.tsx';
import { base } from '../../../../../lib/base.ts';
import { groupesDesDemandes } from '../../../../../lib/demandes-base.ts';
import { lignesEchanges } from '../../../../../lib/echanges-cliente.ts';
import { derniereReclamationParDemande, dernierMessageDesDemandes, ticketsDesDemandes } from '../../../../../lib/echanges-base.ts';
import { comptesDesDemandes, demandesVisibles } from '../../../../../lib/demandes-etat.ts';
import { activite, adresseShopify, enCentimes, panierMoyen, tauxSav } from '../../../../../lib/business.ts';
import type { Activite } from '../../../../../lib/business.ts';
import { achats, clienteDepuis, demandeEnCours, estPro, moisAnnee, phraseCommandes, phraseDemandes, phrasePanierMoyen, phraseSansRythme, rythmeAchat } from '../../../../../lib/fiche-cliente.ts';
import { intentionsDesDossiers } from '../../../../../lib/intentions-dossiers.ts';
import { lireActiviteClient, lireFicheClient } from '../../../../../lib/lecture-directe.ts';
import { avecGarde, cleActivite, ficheGardee } from '../../../../../lib/lecture-gardee.ts';
import type { FicheGardee } from '../../../../../lib/lecture-gardee.ts';
import { after } from 'next/server';
import type { ActiviteClient, ClientAffiche, Lecture } from '../../../../../lib/lecture-directe.ts';
import type { CommandeLegere } from '../../../../../../connectors/shopify.ts';
import { libellePalier, libelleRfm, statut } from '../../../../../lib/libelles.ts';
import { roleCourant } from '../../../../../lib/role.ts';
import type { Role } from '../../../../../lib/role.ts';
import { BOUTONS, FICHE_CLIENTE, NAVIGATION, palierAchatEquipe, profilAchatEquipe } from '../../../../../lib/vocabulaire-equipe.ts';
import { ETIQUETTE_PRO } from '../../../../../../connectors/shopify.ts';
import type { DossierResume } from '../../../../../../store/vue-client.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../../../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../../../../../../store/etats-futurlog.ts';
import { clientParEmpreintes, estOuvert, lecteurSql } from '../../../../../../store/vue-client.ts';
import { retoursDesCommandes } from '../../../../../../store/logistique.ts';
import type { RetourDeCommande } from '../../../../../../store/logistique.ts';
import { RetoursEnCours } from '../../../../../components/retour-commande.tsx';
import { compterRetoursEnCours } from '../../../../../lib/logistique.ts';
import { categoriesFormulaireDesDossiers, empreintesDuClientShopify } from '../../../../../../store/identite.ts';
import '../../clientes.css';
// Suivi de la cliente (components/suivi-cliente.tsx) : ses lignes ont leurs règles dans la feuille de Demandes, chargée aussi en accès direct.
import '../../../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Cliente · SAV Brow.X' };

const ID_CLIENT = /^[1-9]\d{0,19}$/;
const ARIANE = [{ href: '/clients', libelle: NAVIGATION.clientes }];

// ---------- Détails techniques (administration seulement, jamais rendus pour l'équipe) ----------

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

function CommandesTechniques({ f, futurlog, depuis, maintenant }: { f: FicheGardee; futurlog: Map<string, LigneEtatFuturlog>; depuis: Date | null; maintenant: Date }) {
  if (f.commandes.length === 0) return null;
  return (
    <div className="tableau-cadre">
      <table className="empilable compacte">
        <caption className="masque">Commandes du client, codes Shopify et Futurlog</caption>
        <thead><tr><th>Commande</th><th>Créée</th><th>Shopify</th><th>Remboursement</th><th>Retours</th><th>Futurlog</th></tr></thead>
        <tbody>
          {f.commandes.map((c) => (
            <tr key={c.numero}>
              <td data-libelle="Commande" data-rang="1"><LienCommande numero={c.numero} className="code fort" /></td>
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
  );
}

const fmtDateCourte = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
const jours = (n: number): string => `${String(n).replace('.', ',')} jour${n >= 2 ? 's' : ''}`;

// Chronologie (administration) : commandes lues et dossiers SAV, du plus récent au plus ancien, comme la fiche d'avant le lot U5.
function Chronologie({ commandes, dossiers }: { commandes: CommandeLegere[]; dossiers: DossierResume[] }) {
  const elements = [
    ...commandes.flatMap((c) => { const t = Date.parse(c.creeeLe); return Number.isNaN(t) ? [] : [{ le: new Date(t), cle: `c${c.numero}`, genre: 'commande' as const, c }]; }),
    ...dossiers.map((d) => ({ le: d.ouvertLe, cle: `d${d.id}`, genre: 'dossier' as const, d })),
  ].sort((x, y) => y.le.getTime() - x.le.getTime());
  return (
    <section className="section" aria-labelledby="titre-chronologie">
      <div className="entete-section">
        <h3 id="titre-chronologie" className="display-sm">Chronologie</h3>
        <span className="secondaire">commandes et dossiers SAV, du plus récent au plus ancien</span>
      </div>
      {elements.length === 0 ? <EtatVide variante="ligne">Ni commande ni dossier.</EtatVide> : (
        <ol className="conversation chronologie carte" data-chronologie>
          {elements.map((e) => (
            <li key={e.cle} className="etape" data-noeud={e.genre === 'dossier' ? 'humain' : e.c.annuleeLe ? 'echec' : 'message'} data-element={e.cle}>
              <time className="heure" dateTime={e.le.toISOString()} title={dateParis(e.le)}>{fmtDateCourte.format(e.le)}</time>
              <span className="noeud" aria-hidden="true" />
              <div className="etape-corps">
                {e.genre === 'commande' ? (
                  <span className="rangee rangee-serree">
                    <span className="secondaire">Commande</span>
                    <LienCommande numero={e.c.numero} className="code fort" />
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
  );
}

function DetailsTechniques({ f, activiteLue, a, dossiers, futurlog, depuis, maintenant }: {
  f: FicheGardee; activiteLue: Lecture<ActiviteClient | null>; a: Activite | null; dossiers: DossierResume[]; futurlog: Map<string, LigneEtatFuturlog>;
  depuis: Date | null; maintenant: Date;
}) {
  const c = f.client;
  const v = activiteLue.etat === 'ok' ? activiteLue.valeur : null;
  const taux = v === null ? null : tauxSav(dossiers.length, v.ventes.commandes);
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  return (
    <details className="dm-details" data-details-techniques>
      <summary className="dm-details-resume"><span className="fort">Détails techniques</span><span className="secondaire">identifiants, dossiers et tickets</span></summary>
      <div className="dm-details-corps">
        <dl className="paires-ligne">
          <div><dt>Identifiant</dt><dd className="code">{c.id}</dd></div>
          <div><dt>Tags</dt><dd><Tags tags={c.tags} /></dd></div>
          <div><dt>Client depuis</dt><dd className="code">{c.creeLe === null ? <Vide>inconnu</Vide> : dateParis(new Date(c.creeLe))}</dd></div>
          <div><dt>Empreintes</dt><dd>{f.empreintes.length} adresse{f.empreintes.length > 1 ? 's' : ''} jointe{f.empreintes.length > 1 ? 's' : ''} aux dossiers</dd></div>
          <div><dt>Panier moyen</dt><dd>{v?.ventes.panier == null ? <Vide>inconnu</Vide> : formaterCentimes(v.ventes.panier, v.ventes.devise ?? 'EUR')}</dd></div>
          <div><dt>Taux de SAV</dt><dd>{taux === null ? <Vide>inconnu</Vide> : `${String(taux).replace('.', ',')} % (${dossiers.length} dossier${dossiers.length > 1 ? 's' : ''})`}</dd></div>
          <div><dt>Cadence</dt><dd>{a?.cadenceJours == null ? <Vide>inconnue</Vide> : `${jours(a.cadenceJours)}, prochaine le ${fmtDateCourte.format(a.prochaine!)}`}</dd></div>
          <div><dt>Segment RFM</dt><dd>{v?.rfm == null ? <Vide>non calculé</Vide> : <span className="code">{v.rfm}</span>}{v?.rfm != null && ` (${libelleRfm(v.rfm)})`}{v?.palier != null && <span className="secondaire">, {libellePalier(v.palier)}</span>}</dd></div>
          <div><dt>Annulées</dt><dd>{v === null ? <Vide>inconnu</Vide> : `${v.ventes.annulees} non comptée${v.ventes.annulees > 1 ? 's' : ''}`}</dd></div>
          <div><dt>Première</dt><dd className="code">{a?.premiere == null ? <Vide>aucune</Vide> : fmtDateCourte.format(a.premiere)}</dd></div>
          <div><dt>Dernière</dt><dd className="code">{a?.derniere == null ? <Vide>aucune</Vide> : fmtDateCourte.format(a.derniere)}</dd></div>
        </dl>
        {v?.partiel && <p className="secondaire marge-nulle" data-partiel>Activité calculée sur les {v.commandes.length} commandes les plus récentes.</p>}
        {activiteLue.etat !== 'ok' && <SourceIndisponible source="Shopify" lecture={activiteLue} />}
        {f.commandesHorsFenetre > 0 && <p className="secondaire marge-nulle" data-hors-fenetre={f.commandesHorsFenetre}>{f.commandesHorsFenetre} commande(s) comptée(s) par Shopify absente(s) de la lecture : historique incomplet.</p>}
        {f.commandesNonLues && <p className="secondaire marge-nulle">Commandes plus anciennes non lues : seules les {f.commandes.length} plus récentes sont affichées.</p>}
        <CommandesTechniques f={f} futurlog={futurlog} depuis={depuis} maintenant={maintenant} />
        <Chronologie commandes={v?.commandes ?? []} dossiers={dossiers} />
        {ouverts.length > 0 && <TableDossiers dossiers={ouverts} maintenant={maintenant} sansClient legende="Dossiers SAV ouverts du client" />}
        {clos.length > 0 && <TableDossiers dossiers={clos} maintenant={maintenant} sansClient legende="Dossiers SAV clos du client" />}
      </div>
    </details>
  );
}

// ---------- Vue de la fiche, commune aux deux rôles ----------

type LectureActivite = Promise<Lecture<ActiviteClient | null>>;
const activiteDe = (lue: Lecture<ActiviteClient | null>, maintenant: Date): Activite | null =>
  lue.etat === 'ok' && lue.valeur !== null ? activite(lue.valeur.commandes, maintenant) : null;

// Nombre de commandes et montant de l'en-tête, sur la même base (lib/fiche-cliente.ts `phraseCommandes`) : les commandes lues, annulées
// retirées des deux ; sans lecture, les compteurs du compte Shopify, dits comme tels.
async function ResumeCommandes({ activiteP, compte }: { activiteP: LectureActivite; compte: ClientAffiche }) {
  const lue = await activiteP;
  const v = lue.etat === 'ok' ? lue.valeur : null;
  const texte = v !== null
    ? phraseCommandes({ source: 'lues', nb: v.ventes.commandes, montant: v.ventes.total === null ? null : formaterCentimes(v.ventes.total, v.ventes.devise ?? 'EUR'), annulees: v.ventes.annulees, partiel: v.partiel })
    : phraseCommandes({ source: 'compte', nb: compte.commandes, montant: compte.depense === null ? null : formaterMontant(compte.depense.montant, compte.depense.devise), annulees: 0, partiel: false });
  // Panier moyen sur la même base : commandes lues (annulées retirées), sinon compteurs du compte. Inconnu : rien.
  const centimes = v !== null ? v.ventes.panier : panierMoyen(compte.depense === null ? null : enCentimes(compte.depense.montant), compte.commandes);
  const devise = v !== null ? (v.ventes.devise ?? 'EUR') : (compte.depense?.devise ?? 'EUR');
  const panier = phrasePanierMoyen({ source: v !== null ? 'lues' : 'compte', montant: centimes === null ? null : formaterCentimes(centimes, devise), partiel: v?.partiel ?? false });
  if (texte === null && panier === null) return null;
  return <><span data-commandes-base={v !== null ? 'lues' : 'compte'}>{texte}</span>{panier !== null && <span data-panier-moyen> {panier}</span>}</>;
}

// E-mail et téléphone : gardés avec la fiche (Simon, 2026-12-15), affichés sans attendre.
function Contact({ f }: { f: FicheGardee }) {
  if (f.emails.length === 0 && !f.telephone) return null;
  return (
    <p className="fc-contact secondaire marge-nulle" data-contact>
      {f.emails.map((e, i) => <span key={e} data-adresse={i}>{e}</span>)}
      {f.telephone && <span>{f.telephone}</span>}
    </p>
  );
}

async function Rythme({ activiteP, maintenant, role }: { activiteP: LectureActivite; maintenant: Date; role: Role }) {
  const lue = await activiteP;
  if (lue.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lue} role={role} />;
  const v = lue.valeur;
  const commandes = v?.commandes ?? [];
  const a = activiteDe(lue, maintenant);
  const r = a === null ? null : rythmeAchat(a, maintenant);
  const nb = commandes.filter((c) => c.annuleeLe === null).length;
  // Profil d'achat Shopify en mots (« fidèle, devrait acheter normalement ») ; une valeur hors liste ne s'écrit pas.
  const profil = [v?.rfm == null ? null : profilAchatEquipe(v.rfm), v?.palier == null ? null : palierAchatEquipe(v.palier)].filter((x) => x !== null).join(', ').toLocaleLowerCase('fr') || null;
  return (
    <div className="carte carte-synthese fc-rythme" data-rythme={r === null ? 'aucun' : r.enRetard ? 'retard' : 'a-venir'}>
      {r === null ? (
        <p className="fc-phrase marge-nulle" data-commandes-reelles={nb}>{phraseSansRythme(nb)}</p>
      ) : (
        <div className="fc-phrases">
          <p className="fc-phrase marge-nulle" data-mesure="cadence">{r.cadence}</p>
          <p className={`fc-phrase marge-nulle${r.enRetard ? ' fc-phrase-retard' : ''}`} data-mesure="prochaine">{r.prochaine}</p>
        </div>
      )}
      {nb > 0 && <FriseAchats commandes={commandes} prochaine={r === null ? null : a!.prochaine} enRetard={r?.enRetard ?? false} maintenant={maintenant} />}
      {profil && <p className="secondaire marge-nulle" data-mesure="profil">Profil d&apos;achat selon Shopify : {profil}.</p>}
    </div>
  );
}

// Ses commandes : rendues tout de suite (fiche lue), montants ajoutés quand l'activité arrive (fallback sans montants).
async function CommandesLues({ activiteP, f, futurlog, maintenant, retours }: { activiteP: LectureActivite; f: FicheGardee; futurlog: Map<string, LigneEtatFuturlog>; maintenant: Date; retours: ReadonlyMap<string, readonly RetourDeCommande[]> }) {
  const lue = await activiteP;
  const v = lue.etat === 'ok' ? lue.valeur : null;
  const montants = new Map((v?.commandes ?? []).flatMap((x) => (x.total === null ? [] : [[x.numero, formaterMontant(x.total.montant, x.total.devise)] as const])));
  return <CommandesCliente commandes={f.commandes} montants={montants} futurlog={futurlog} maintenant={maintenant} retours={retours} />;
}

async function DetailsLus(p: { activiteP: LectureActivite; f: FicheGardee; dossiers: DossierResume[]; futurlog: Map<string, LigneEtatFuturlog>; depuis: Date | null; maintenant: Date }) {
  const lue = await p.activiteP;
  return <DetailsTechniques f={p.f} activiteLue={lue} a={activiteDe(lue, p.maintenant)} dossiers={p.dossiers} futurlog={p.futurlog} depuis={p.depuis} maintenant={p.maintenant} />;
}

// En-tête tant que la fiche n'est pas lue (ou si Shopify ne répond pas) : l'équipe voit « Cliente », l'administration l'identifiant.
function TeteAttente({ id, role }: { id: string; role: Role }) {
  if (role === 'equipe') return <EnTeteEquipe ariane={ARIANE} titre="Cliente" courant="Cliente" />;
  return <EnTeteEquipe ariane={ARIANE} titre={<>Cliente Shopify <span className="code">{id}</span></>} courant={`Cliente Shopify ${id}`} />;
}

// CRM-AUDIT-VISUEL-1203 : Shopify sans réponse ou non branché, la fiche garde les demandes que la base connaît pour ce client (adresses rattachées
// par le passage, store/identite.ts), comme « Ses autres demandes » de la page d'une demande : « Voir sa fiche » ne mène plus à une page vide.
// Ni nom, ni commandes, ni montants : Shopify seul les donne. Aucune adresse rattachée : rien de plus que la phrase de la source.
async function DemandesEnBase({ id }: { id: string }) {
  const db = base().db;
  const maintenant = new Date();
  const empreintes = await empreintesDuClientShopify(db, id).catch(() => [] as string[]);
  const dossiers = empreintes.length === 0 ? [] : await clientParEmpreintes(lecteurSql(db), empreintes).catch(() => [] as DossierResume[]);
  if (dossiers.length === 0) return null;
  const ids = dossiers.map((d) => d.id);
  const [intentions, groupes, categories] = await Promise.all([
    intentionsDesDossiers(ids), groupesDesDemandes(db, ids, maintenant), categoriesFormulaireDesDossiers(db, ids).catch(() => new Map<number, string>()),
  ]);
  const visibles = demandesVisibles(dossiers, groupes);
  return (
    <>
      <Section titre={FICHE_CLIENTE.titreDemandes} id="titre-demandes">
        <div className="carte fc-carte" data-demandes={visibles.length} data-source="base">
          <p className="fc-phrase-demandes marge-nulle">{phraseDemandes(comptesDesDemandes(dossiers, groupes), null)}</p>
          {visibles.length > 0 && <ListeDemandes demandes={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} categories={categories} />}
        </div>
      </Section>
      <Suspense fallback={<Squelette lignes={2} hauteur={32} libelle={FICHE_CLIENTE.titreSuivi} />}><SuiviCliente ids={visibles.map((d) => d.id)} maintenant={maintenant} /></Suspense>
    </>
  );
}

async function Fiche({ id, role }: { id: string; role: Role }) {
  // Les deux lectures partent ensemble ; seule la fiche est attendue ici (borner ne rejette jamais : une promesse non attendue ne fuit pas).
  // Activité gardée aussi (même clé que la page d'une demande) : affichée sans attendre Shopify, relue après coup.
  const activiteP = avecGarde({ db: base().db, differer: after }, cleActivite(id), () => lireActiviteClient(process.env, id));
  const lecture = await ficheGardee({ db: base().db, differer: after }, id, () => lireFicheClient(process.env, id));
  if (lecture.etat !== 'ok') return <><TeteAttente id={id} role={role} /><SourceIndisponible source="Shopify" lecture={lecture} role={role} /><DemandesEnBase id={id} /></>;
  const f = lecture.valeur;
  if (f === null) return <><TeteAttente id={id} role={role} /><EtatVide action={<Link href="/clients">Voir les clientes</Link>}>Aucune cliente Shopify ne porte ce numéro.</EtatVide></>;
  const maintenant = new Date();
  const db = base().db;
  const empreintesP = empreintesDuClientShopify(db, id).catch(() => [] as string[]).then((rattachees) => [...new Set([...f.empreintes, ...rattachees])]);
  const [dossiers, etats, retours] = await Promise.all([
    // Adresses des commandes Shopify, plus celles d'où la cliente a écrit au SAV, rattachées à ce client au passage (autre adresse, même nom).
    empreintesP.then((empreintes) => clientParEmpreintes(lecteurSql(db), empreintes)),
    etatsFuturlogDe(db, f.commandes.map((c) => c.numero)),
    // Retours de ses commandes (RETOURS-FICHE-1202), liés par le seul n° de commande ; lecture en panne : la fiche se lit sans cette colonne, jamais une 500.
    retoursDesCommandes(db, f.commandes.map((c) => c.numero)).catch(() => new Map<string, RetourDeCommande[]>()),
  ]);
  const idsDemandes = dossiers.map((d) => d.id);
  const [intentions, groupes, categories, dates, reclamations, marques] = await Promise.all([
    intentionsDesDossiers(idsDemandes), groupesDesDemandes(db, idsDemandes, maintenant),
    categoriesFormulaireDesDossiers(db, idsDemandes).catch(() => new Map<number, string>()),
    // « Ses échanges » : date du dernier message et réclamation Futurlog de toutes ses demandes, en une requête chacune (pas de N+1) ; en échec, la liste sans ces lignes.
    dernierMessageDesDemandes(db, idsDemandes).catch(() => new Map<number, { le: Date; source: 'gmail' | 'lecture' }>()),
    ticketsDesDemandes(db, idsDemandes).then((t) => derniereReclamationParDemande(t)).catch(() => null),
    // Lot M3 : réponses de la cliente à un e-mail marketing (identifiant Shopify et adresses de ses demandes) ; module coupé : aucune.
    empreintesP.then((empreintes) => marquesMarketing({ clientShopify: id, empreintes })),
  ]);
  const echanges = new Map(idsDemandes.map((id) => [id, lignesEchanges({ dernierMessage: dates.get(id) ?? null, reclamation: reclamations?.get(id) ?? null }, maintenant)] as const));
  // Même règle que Demandes (lib/demandes-etat.ts) : « non réglée » = à vous de répondre ou en cours ; « autre demande » n'en est pas une.
  // Un e-mail ignoré n'est pas une demande (absent de Demandes) : ni compté, ni listé, ni visé par « Voir sa demande en cours ».
  const visibles = demandesVisibles(dossiers, groupes);
  const statuts = new Map(visibles.map((d) => [d.id, statutDemande(d, maintenant, groupes)]));
  const comptes = comptesDesDemandes(dossiers, groupes);
  const enCours = visibles.filter((d) => demandeNonReglee(statuts.get(d.id)!)).map((d) => ({ id: d.id, majLe: d.majLe, statut: statuts.get(d.id)! }));
  const futurlog = new Map(etats.lignes.map((l) => [l.commande, l]));
  const c = f.client;
  const nom = c.nom ?? FICHE_CLIENTE.sansNom;
  const pro = estPro(c.tags, ETIQUETTE_PRO);
  // Création du compte ou plus ancienne commande affichée (annulées comprises) : jamais après une commande de la page.
  const depuis = clienteDepuis(c.creeLe, f.commandes);
  const shopify = adresseShopify(process.env.SHOPIFY_STORE_HANDLE ?? '', { type: 'cliente', id: c.id });
  const demande = demandeEnCours(enCours);
  // Une seule action en encre : la demande en cours si elle existe, sinon Shopify.
  const actions = (
    <>
      {demande && <Link href={`/dossiers/${demande.id}`} className="bouton bouton-principal" data-action="demande">{BOUTONS.voirSaDemande}</Link>}
      {shopify && <a href={shopify} target="_blank" rel="noopener noreferrer" className={`bouton ${demande ? 'bouton-secondaire' : 'bouton-principal'}`} data-action="shopify">{FICHE_CLIENTE.ouvrirShopify}</a>}
    </>
  );
  const a2 = achats(f.commandes);
  const tableauSansMontants = <CommandesCliente commandes={f.commandes} montants={null} futurlog={futurlog} maintenant={maintenant} retours={retours} />;
  const enCoursRetour = compterRetoursEnCours(retours);
  return (
    <>
      <EnTeteEquipe
        ariane={ARIANE}
        titre={<span className="coupe">{nom}</span>}
        courant={nom}
        marqueurs={pro ? <span className="marqueur etat-ombre" data-pro>{FICHE_CLIENTE.professionnelle}</span> : undefined}
        actions={actions}
        phrase={
          <div className="fc-identite">
            <p className="fc-resume marge-nulle" data-resume>
              {depuis && <span data-depuis={depuis.toISOString().slice(0, 10)}>Cliente depuis {moisAnnee(depuis)}. </span>}
              <Suspense fallback={null}><ResumeCommandes activiteP={activiteP} compte={c} /></Suspense>
            </p>
            <RetoursEnCours n={enCoursRetour} />
            <Contact f={f} />
          </div>
        }
      />

      <Section titre={FICHE_CLIENTE.titreRythme} id="titre-rythme">
        <Suspense fallback={<Squelette lignes={3} hauteur={24} libelle="Lecture de ses achats" />}><Rythme activiteP={activiteP} maintenant={maintenant} role={role} /></Suspense>
      </Section>

      <div className="deux">
        <Section titre={FICHE_CLIENTE.titreAchats} id="titre-achats">
          <div className="carte fc-carte">
            {f.commandes.length === 0 ? <p className="secondaire marge-nulle">{FICHE_CLIENTE.aucunAchat}</p> : <ProduitsAchetes a={a2} nonLues={f.commandesNonLues} />}
          </div>
        </Section>
        <Section titre={FICHE_CLIENTE.titreDemandes} id="titre-demandes">
          <div className="carte fc-carte" data-demandes={visibles.length}>
            <p className="fc-phrase-demandes marge-nulle">{phraseDemandes(comptes, f.commandesNonLues ? null : f.commandes.filter((x) => x.annuleeLe === null).length)}</p>
            <MarquesMarketing marques={marques} admin={role === 'admin'} quand={(le) => quand(le, maintenant)} />
            {visibles.length > 0 && <ListeDemandes demandes={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} categories={categories} echanges={echanges} />}
          </div>
        </Section>
      </div>

      <Suspense fallback={<Squelette lignes={2} hauteur={32} libelle={FICHE_CLIENTE.titreSuivi} />}><SuiviCliente ids={visibles.map((d) => d.id)} maintenant={maintenant} /></Suspense>

      <Section titre={FICHE_CLIENTE.titreCommandes} id="titre-commandes">
        {f.commandes.length === 0 ? <EtatVide variante="ligne">{FICHE_CLIENTE.aucunAchat}</EtatVide> : (
          <>
            <Suspense fallback={tableauSansMontants}><CommandesLues activiteP={activiteP} f={f} futurlog={futurlog} maintenant={maintenant} retours={retours} /></Suspense>
            {f.commandesNonLues && <p className="caption secondaire marge-nulle">{FICHE_CLIENTE.commandesPlusAnciennes}</p>}
          </>
        )}
      </Section>

      {role === 'admin' && (
        <Suspense fallback={<Squelette lignes={2} hauteur={32} libelle="Lecture des détails techniques" />}>
          <DetailsLus activiteP={activiteP} f={f} dossiers={dossiers} futurlog={futurlog} depuis={etats.depuis} maintenant={maintenant} />
        </Suspense>
      )}
    </>
  );
}

export default async function ClientShopify({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!ID_CLIENT.test(id)) notFound();
  const role = (await roleCourant()) ?? 'equipe';
  return (
    <Suspense fallback={<><TeteAttente id={id} role={role} /><Squelette lignes={6} libelle="Lecture de la fiche" /></>}>
      <Fiche id={id} role={role} />
    </Suspense>
  );
}
