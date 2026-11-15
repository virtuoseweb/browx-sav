// Clients (docs/application.md §3) : la fiche client Shopify tient lieu de CRM. Liste des clients Shopify par segment (lot L17 :
// customerSegmentMembers, total exact, tri par en-tête, filtres en liste blanche dans l'URL, pagination par curseur), avec leurs dossiers
// SAV joints par l'empreinte de leur adresse ; vue « avec un dossier SAV » tirée de la base, enrichie du nom Shopify. Shopify indisponible :
// la liste de la base reste lisible, par empreinte. Nom et adresse ne vivent que le temps du rendu ; la recherche reste en POST.
//
// Lot « Listes » : taille de page au choix (25, 50, 100, dans la limite de lecture), « Page X sur Y » calculé du total exact, Première / Précédente /
// Suivante / Dernière, colonnes avec leur unité et panier moyen (lib/pages-liste.ts, lecture par curseurs gardés en mémoire du processus).
//
// Lot U5 (docs/ux-equipe.md §3.4) : rôle equipe, le carnet. Groupes (segments) en mots d'équipe, filtre « Dernière commande », lignes nom,
// commandes, montant total, dernière commande ; aucune empreinte, aucun identifiant ; ni la vue « avec un dossier SAV » (faite d'empreintes)
// ni la lecture de secours par la base. clientes par page au choix, les mêmes à toutes les largeurs (le serveur ignore la largeur de l'écran) ; au téléphone,
// une carte par cliente (clientes.css). « Préparer un e-mail à ce groupe » n'apparaît qu'avec la page E-mails clientes (EMAILS_PRETE, lot U6).
import Link from 'next/link';
import { Suspense } from 'react';
import 'server-only';
import { GroupeIllisible, empreinteCourte, formaterCentimes, formaterMontant, formaterNombre, hrefClient, hrefClientShopify, LienCommande } from '../../../../components/crm.tsx';
import { EnTete, EtatVide, Section, SourceIndisponible, SqueletteTableau, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { Recherche } from '../../../../components/recherche.tsx';
import { base } from '../../../../lib/base.ts';
import { hrefListe, lectureCourteShopify, lireEtatListe, premierePage } from '../../../../lib/business.ts';
import type { EtatListe } from '../../../../lib/business.ts';
import { etatsParEmpreintes } from '../../../../lib/demandes-base.ts';
import { COMPTES_VIDES } from '../../../../lib/demandes-etat.ts';
import { lireComptesSegments, lireNomsClients, lireSegmentPage } from '../../../../lib/lecture-directe.ts';
import type { NomDeClient } from '../../../../lib/lecture-directe.ts';
import { LIBELLES_SEGMENT } from '../../../../lib/libelles.ts';
import { avecIdentites } from '../../../../lib/noms-clients.ts';
import { Pagination } from '../../../../components/pagination-liste.tsx';
import { TAILLE_PAGE_DEFAUT } from '../../../../lib/pages-liste.ts';
import { LISTES, totalGroupe, totalSegment } from '../../../../lib/vocabulaire-listes.ts';
import { EMAILS_PRETE, roleCourant } from '../../../../lib/role.ts';
import type { Role } from '../../../../lib/role.ts';
import { BOUTONS, FICHE_CLIENTE, SEGMENTS_EQUIPE, bilanEtat } from '../../../../lib/vocabulaire-equipe.ts';
import { dateCourte } from '../../../../lib/fiche-cliente.ts';
import '../clientes.css';
import '../listes.css';
import { PERIODES_DERNIERE, SEGMENTS, SEUIL_GRAND_COMPTE } from '../../../../../connectors/shopify.ts';
import type { Segment, Tri } from '../../../../../connectors/shopify.ts';
import { lecteurSql, resumeParEmpreintes } from '../../../../../store/vue-client.ts';
import type { ClientActif, ResumeClient } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clientes · SAV Brow.X' };

const NB_CLIENTS = 50;

type Parametres = Record<string, string | string[] | undefined>;

const PERIODES: Record<keyof typeof PERIODES_DERNIERE, string> = {
  moins_30j: 'il y a moins de 30 jours', moins_90j: 'il y a moins de 90 jours', moins_365j: 'il y a moins d\'un an',
  plus_90j: 'il y a plus de 90 jours', plus_180j: 'il y a plus de 180 jours', plus_365j: 'il y a plus d\'un an',
};

function Dossiers({ r }: { r: ResumeClient | undefined }) {
  if (r === undefined) return <Vide>aucun</Vide>;
  return <span className="code">{r.ouverts} ouvert{r.ouverts > 1 ? 's' : ''} / {r.dossiers}</span>;
}

// Onglets de segments, soulignés, avec le compteur exact de chaque segment (sans les filtres) ; « ? » si ce compteur n'a pas été lu.
// Équipe : les groupes en mots d'équipe (Toutes, Fidèles, À relancer…), sans la vue par empreinte.
function Onglets({ etat, comptes, role }: { etat: EtatListe | null; comptes: Partial<Record<Segment, number | null>> | null; role: Role }) {
  const libelles = role === 'equipe' ? SEGMENTS_EQUIPE : LIBELLES_SEGMENT;
  return (
    <nav className="onglets onglets-soulignes" aria-label={role === 'equipe' ? 'Groupes de clientes' : 'Segments de clients'}>
      {SEGMENTS.map((s) => {
        const n = comptes?.[s];
        return (
          <Link key={s} href={hrefListe(premierePage({ ...(etat ?? lireEtatListe({})), segment: s }))} className="onglet" aria-current={etat?.segment === s ? 'page' : undefined} data-segment={s} title={libelles[s]?.definition}>
            {libelles[s]?.titre ?? s}
            {comptes !== null && <span className="onglet-compte" data-compte={s}>{n === null || n === undefined ? '?' : formaterNombre(n)}</span>}
          </Link>
        );
      })}
      {role === 'admin' && <Link href="/clients?vue=sav" className="onglet" aria-current={etat === null ? 'page' : undefined}>Avec un dossier SAV</Link>}
    </nav>
  );
}

async function OngletsComptes({ etat, role }: { etat: EtatListe | null; role: Role }) {
  const l = await lectureCourteShopify(`comptes:${SEGMENTS.join()}`, () => lireComptesSegments(process.env, SEGMENTS));
  return <Onglets etat={etat} role={role} comptes={l.etat === 'ok' ? l.valeur : Object.fromEntries(SEGMENTS.map((s) => [s, null]))} />;
}

// Filtre de l'équipe : la dernière commande seulement (§3.4), en GET ; groupe et tri gardés en champs cachés.
function FiltreEquipe({ etat }: { etat: EtatListe }) {
  const f = etat.filtres;
  return (
    <form className="filtres carnet-filtres" method="get" action="/clients" aria-label="Filtrer le carnet">
      {etat.segment !== 'acheteurs' && <input type="hidden" name="segment" value={etat.segment} />}
      {etat.tri !== 'depense' && <input type="hidden" name="tri" value={etat.tri} />}
      {!etat.inverse && <input type="hidden" name="sens" value="asc" />}
      {etat.taille !== TAILLE_PAGE_DEFAUT && <input type="hidden" name="taille" value={etat.taille} />}
      {/* « Nouvelles sans 2e achat » (U6, `cnb`) : gardé au renvoi du formulaire, dit en clair, retirable. */}
      {f.commandesExactes !== undefined && <input type="hidden" name="cnb" value={f.commandesExactes} />}
      {f.commandesExactes !== undefined && (
        <p className="filtre caption" data-filtre="cnb">{FICHE_CLIENTE.commandesExactes(f.commandesExactes)}{' '}
          <Link href={hrefListe(premierePage({ ...etat, filtres: { ...f, commandesExactes: undefined } }))}>{FICHE_CLIENTE.retirerFiltre}</Link></p>
      )}
      <label className="filtre"><span>{FICHE_CLIENTE.derniereCommande}</span>
        <select className="champ champ-filtre" name="derniere" defaultValue={f.derniere ?? ''}>
          <option value="">{FICHE_CLIENTE.toutes}</option>
          {Object.entries(PERIODES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <button type="submit" className="bouton bouton-secondaire">{FICHE_CLIENTE.filtrer}</button>
    </form>
  );
}

// Carnet de l'équipe : une ligne par cliente (nom, commandes, montant total, panier moyen, dernière commande), triable par en-tête ; au téléphone, une carte.
async function Carnet({ etat }: { etat: EtatListe }) {
  const lecture = await lireSegmentPage(process.env, { segment: etat.segment, filtres: etat.filtres, tri: etat.tri, inverse: etat.inverse, apres: etat.apres, taille: etat.taille, page: etat.page });
  if (lecture.etat !== 'ok') return <GroupeIllisible groupe={SEGMENTS_EQUIPE[etat.segment]?.titre ?? etat.segment} href={hrefListe(etat)} lecture={lecture} role="equipe" />;
  const { lignes, total } = lecture.valeur;
  const maintenant = new Date();
  // Bilan des demandes de la page, en une requête sur l'adresse de chaque ligne (l'empreinte reste sur le serveur). Lecture en échec : pas de colonne, jamais un « aucune » faux.
  const etats = await etatsParEmpreintes(base().db, lignes.flatMap((c) => (c.empreinte === null ? [] : [c.empreinte])), maintenant).catch(() => null);
  const titre = <p className="carnet-total" data-total={total}><span className="fort">{totalGroupe(total)}</span></p>;
  if (lignes.length === 0) return <>{titre}<EtatVide variante="ligne">{lecture.valeur.page > 1 ? LISTES.pageVide : FICHE_CLIENTE.aucuneCliente}</EtatVide>{lecture.valeur.page > 1 && <Pagination etat={etat} lue={lecture.valeur} libelle="Pages du carnet" />}</>;
  return (
    <>
      {titre}
      <div className="tableau-cadre">
        <table className="carnet" data-source="shopify" data-segment={etat.segment}>
          <caption className="masque">Clientes du groupe {SEGMENTS_EQUIPE[etat.segment]?.titre}, triées par en-tête</caption>
          <thead>
            <tr>
              <th>Cliente</th>
              <EnTeteTri etat={etat} tri="commandes">{LISTES.colCommandes}</EnTeteTri>
              <EnTeteTri etat={etat} tri="depense">{LISTES.colDepense}</EnTeteTri>
              <th className="nombre">{LISTES.colPanier}</th>
              <EnTeteTri etat={etat} tri="derniere">{LISTES.colDerniere}</EnTeteTri>
              {etats !== null && <th className="carnet-demandes-th">{FICHE_CLIENTE.colDemandes}</th>}
            </tr>
          </thead>
          <tbody>
            {lignes.map((c) => {
              // Sans adresse (empreinte null), rien n'est lu : « inconnu », comme les autres colonnes, jamais un « aucune » faux ; lue à zéro : « aucune ».
              const bilan = etats === null || c.empreinte === null ? null : bilanEtat(etats.get(c.empreinte) ?? COMPTES_VIDES);
              return (
              <tr key={c.id} data-cliente>
                <td className="carnet-nom"><Link href={hrefClientShopify(c.id)} className="fort">{c.nom ?? FICHE_CLIENTE.sansNom}</Link></td>
                <td className={`nombre${etat.tri === 'commandes' ? ' tri-actif' : ''}`} data-valeur="commandes">{c.commandes === null ? <Vide>inconnu</Vide> : <>{c.commandes}<span className="carnet-unite"> commande{c.commandes > 1 ? 's' : ''}</span></>}</td>
                <td className={`nombre${etat.tri === 'depense' ? ' tri-actif' : ''}`} data-valeur="depense">{c.depense === null ? <Vide>inconnu</Vide> : <>{formaterMontant(c.depense.montant, c.depense.devise)}<span className="carnet-unite"> TTC</span></>}</td>
                <td className="nombre" data-valeur="panier">{c.panier === null || c.depense === null ? <Vide>inconnu</Vide> : <><span className="carnet-prefixe">panier moyen </span>{formaterCentimes(c.panier, c.depense.devise)}<span className="carnet-unite"> TTC</span></>}</td>
                <td className={`nombre${etat.tri === 'derniere' ? ' tri-actif' : ''}`}>{c.derniereCommande === null ? <Vide>aucune</Vide> : <><span className="carnet-prefixe">dernière le </span>{dateCourte(new Date(c.derniereCommande.creeeLe), maintenant)}</>}</td>
                {etats !== null && <td className="carnet-demandes" data-valeur="demandes">{bilan === null ? <Vide>inconnu</Vide> : bilan === '' ? <Vide>aucune</Vide> : <><span className="carnet-prefixe">demandes : </span>{bilan}</>}</td>}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {etats !== null && <p className="caption secondaire marge-nulle" data-limite-demandes>{FICHE_CLIENTE.limiteCarnet}</p>}
      <Pagination etat={etat} lue={lecture.valeur} libelle="Pages du carnet" />
    </>
  );
}

// Filtres en GET (nombres et périodes seulement, aucun texte libre) ; segment et tri gardés en champs cachés.
function Filtres({ etat }: { etat: EtatListe }) {
  const f = etat.filtres;
  const actifs = f.commandesMin !== undefined || f.depenseMin !== undefined || f.derniere !== undefined;
  return (
    <form className="filtres" method="get" action="/clients" aria-label="Filtres de la liste">
      {etat.segment !== 'acheteurs' && <input type="hidden" name="segment" value={etat.segment} />}
      {etat.tri !== 'depense' && <input type="hidden" name="tri" value={etat.tri} />}
      {!etat.inverse && <input type="hidden" name="sens" value="asc" />}
      {etat.taille !== TAILLE_PAGE_DEFAUT && <input type="hidden" name="taille" value={etat.taille} />}
      <label className="filtre"><span className="caption-mono secondaire">Commandes au moins</span>
        <input className="champ champ-filtre" type="number" name="cmin" min={1} max={100000} step={1} inputMode="numeric" defaultValue={f.commandesMin} /></label>
      <label className="filtre"><span className="caption-mono secondaire">Dépensé au moins (€)</span>
        <input className="champ champ-filtre" type="number" name="dmin" min={1} max={10000000} step={1} inputMode="numeric" defaultValue={f.depenseMin} /></label>
      <label className="filtre"><span className="caption-mono secondaire">Dernière commande</span>
        <select className="champ champ-filtre" name="derniere" defaultValue={f.derniere ?? ''}>
          <option value="">toutes</option>
          {Object.entries(PERIODES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <button type="submit" className="bouton bouton-principal">Filtrer</button>
      {actifs && <Link className="bouton bouton-secondaire" href={hrefListe(premierePage({ ...etat, filtres: {} }))}>Effacer les filtres</Link>}
    </form>
  );
}

// En-tête triable : un lien qui trie par cette colonne (décroissant d'abord), ou inverse le sens si elle trie déjà.
function EnTeteTri({ etat, tri, children }: { etat: EtatListe; tri: Tri; children: string }) {
  const actif = etat.tri === tri;
  const href = hrefListe(premierePage({ ...etat, tri, inverse: actif ? !etat.inverse : true }));
  return (
    <th className={`nombre th-tri${actif ? ' tri-actif' : ''}`} aria-sort={actif ? (etat.inverse ? 'descending' : 'ascending') : undefined}>
      <Link href={href} data-tri={tri}>{children}<span className="tri-sens" aria-hidden="true">{actif ? (etat.inverse ? '↓' : '↑') : ''}</span></Link>
    </th>
  );
}

async function ListeSegment({ etat }: { etat: EtatListe }) {
  const lecture = await lireSegmentPage(process.env, { segment: etat.segment, filtres: etat.filtres, tri: etat.tri, inverse: etat.inverse, apres: etat.apres, taille: etat.taille, page: etat.page });
  if (lecture.etat !== 'ok') {
    return <GroupeIllisible groupe={LIBELLES_SEGMENT[etat.segment]?.titre ?? etat.segment} href={hrefListe(etat)} lecture={lecture} role="admin" />;
  }
  const { lignes, total } = lecture.valeur;
  const maintenant = new Date();
  const resumes = await resumeParEmpreintes(lecteurSql(base().db), lignes.flatMap((c) => (c.empreinte === null ? [] : [c.empreinte])), maintenant);
  const titre = <p className="total-liste" data-total={total}><span className="fort">{totalSegment(total)}</span></p>;
  if (lignes.length === 0) return <>{titre}<EtatVide variante="ligne">{lecture.valeur.page > 1 ? LISTES.pageVide : 'Aucun client dans ce segment avec ces filtres.'}</EtatVide>{lecture.valeur.page > 1 && <Pagination etat={etat} lue={lecture.valeur} libelle="Pages de la liste" />}</>;
  return (
    <>
      {titre}
      <div className="tableau-cadre">
        <table className="empilable compacte" data-source="shopify" data-segment={etat.segment}>
          <caption className="masque">Clients du segment {LIBELLES_SEGMENT[etat.segment]?.titre}, triés par en-tête</caption>
          <thead>
            <tr>
              <th>Client</th>
              <EnTeteTri etat={etat} tri="commandes">{LISTES.colCommandes}</EnTeteTri>
              <EnTeteTri etat={etat} tri="depense">{LISTES.colDepense}</EnTeteTri>
              <th className="nombre">{LISTES.colPanier}</th>
              <EnTeteTri etat={etat} tri="derniere">{LISTES.colDerniere}</EnTeteTri>
              <EnTeteTri etat={etat} tri="anciennete">Client depuis</EnTeteTri>
              <th>Dossiers SAV</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((c) => {
              const r = c.empreinte === null ? undefined : resumes.get(c.empreinte);
              return (
                <tr key={c.id} data-client={c.id}>
                  <td data-libelle="Client" data-rang="1" className="td-souple">
                    <span className="rangee"><Link href={hrefClientShopify(c.id)} className="fort">{c.nom ?? 'sans nom'}</Link><span className="code secondaire">{c.id}</span></span>
                  </td>
                  <td data-libelle="Commandes (nombre)" data-rang="2" className={`nombre${etat.tri === 'commandes' ? ' tri-actif' : ''}`} data-valeur="commandes">{c.commandes ?? <Vide>inconnu</Vide>}</td>
                  <td data-libelle="Dépensé (total TTC)" data-rang="2" className={`nombre${etat.tri === 'depense' ? ' tri-actif' : ''}`} data-valeur="depense">{c.depense === null ? <Vide>inconnu</Vide> : formaterMontant(c.depense.montant, c.depense.devise)}</td>
                  <td data-libelle="Panier moyen (TTC)" data-rang="2" className="nombre" data-valeur="panier">{c.panier === null || c.depense === null ? <Vide>inconnu</Vide> : formaterCentimes(c.panier, c.depense.devise)}</td>
                  <td data-libelle="Dernière commande" data-rang="1" className={etat.tri === 'derniere' ? 'tri-actif' : undefined}>
                    {c.derniereCommande === null ? <Vide>aucune</Vide>
                      : <span className="rangee"><LienCommande numero={c.derniereCommande.numero} className="code" /><span className="code secondaire">{dateParis(new Date(c.derniereCommande.creeeLe))}</span></span>}
                  </td>
                  <td data-libelle="Client depuis" data-rang="3" className="code">{c.creeLe === null ? <Vide>inconnu</Vide> : dateParis(new Date(c.creeLe)).slice(0, 10)}</td>
                  <td data-libelle="Dossiers SAV" data-rang="2" className="td-court"><Dossiers r={r} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination etat={etat} lue={lecture.valeur} libelle="Pages de la liste" />
    </>
  );
}

// Clients de la base (au moins un dossier SAV). `noms` : nom du client Shopify par empreinte, null quand Shopify n'a pas été lu.
const clientsBase = (): Promise<ClientActif[]> => lecteurSql(base().db).derniersClients(new Date(), NB_CLIENTS);

function ListeBase({ clients, noms }: { clients: ClientActif[]; noms: Record<string, NomDeClient> | null }) {
  if (clients.length === 0) return <EtatVide variante="ligne">Aucun client : aucun dossier n&apos;a encore de demandeur connu.</EtatVide>;
  return (
    <div className="tableau-cadre">
      <table className="empilable" data-source="base">
        <caption className="masque">Clients avec au moins un dossier SAV, le dernier message d&apos;abord</caption>
        <thead><tr><th>Client</th><th className="nombre">Dossiers</th><th className="nombre">Ouverts</th><th>Dernier message</th></tr></thead>
        <tbody>
          {clients.map((c) => {
            const n = noms?.[c.empreinte];
            return (
              <tr key={c.empreinte} data-client={c.empreinte}>
                <td data-libelle="Client">
                  <span className="rangee">
                    {n?.nom ? <span className="fort">{n.nom}</span> : null}
                    <Link href={hrefClient(c.empreinte)} className={n?.nom ? 'code secondaire' : 'code fort'} title={c.empreinte}>{empreinteCourte(c.empreinte)}</Link>
                  </span>
                </td>
                <td data-libelle="Dossiers" className="nombre">{c.dossiers}</td>
                <td data-libelle="Ouverts" className="nombre">{c.ouverts}</td>
                <td data-libelle="Dernier message" className="code">{dateParis(c.dernier)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Vue « avec un dossier SAV » : la base d'abord, puis le nom Shopify de chaque client, retrouvé par les commandes que ses dossiers citent
// (une requête pour toute la page). Nom affiché seulement si l'empreinte de l'adresse de la commande est celle du client.
async function ListeAvecDossier() {
  const clients = await clientsBase();
  const resumes = await resumeParEmpreintes(lecteurSql(base().db), clients.map((c) => c.empreinte), new Date());
  const lecture = await lireNomsClients(process.env, clients.map((c) => ({ empreinte: c.empreinte, numeros: resumes.get(c.empreinte)?.commandes ?? [] })));
  if (lecture.etat !== 'ok') {
    return (
      <>
        <SourceIndisponible source="Shopify" lecture={lecture} />
        <ListeBase clients={clients} noms={null} />
      </>
    );
  }
  return <ListeBase clients={clients} noms={await avecIdentites(lecture.valeur, clients.map((c) => c.empreinte))} />;
}

export default async function Clients({ searchParams }: { searchParams: Promise<Parametres> }) {
  const p = await searchParams;
  const role = (await roleCourant()) ?? 'equipe';
  if (role === 'equipe') {
    const etat = lireEtatListe(p);
    const groupe = SEGMENTS_EQUIPE[etat.segment];
    return (
      <>
        <EnTete titre={FICHE_CLIENTE.titreCarnet} />
        <Recherche variante="page" />
        <Suspense fallback={<Onglets etat={etat} comptes={null} role={role} />}><OngletsComptes etat={etat} role={role} /></Suspense>
        <Section titre={groupe?.titre ?? FICHE_CLIENTE.titreCarnet} id="titre-clientes" action={<span className="secondaire">{groupe?.definition}{etat.segment === 'grands_comptes' ? ` (${formaterNombre(SEUIL_GRAND_COMPTE)} €)` : ''}</span>}>
          <div className="entete-ligne">
            <FiltreEquipe etat={etat} />
            {EMAILS_PRETE && <Link className="bouton bouton-secondaire" href={`/emails?groupe=${etat.segment}`}>{BOUTONS.preparerEmail}</Link>}
          </div>
          <Suspense key={hrefListe(etat)} fallback={<SqueletteTableau lignes={8} libelle="Lecture du carnet" />}><Carnet etat={etat} /></Suspense>
        </Section>
      </>
    );
  }
  const avecDossier = p.vue === 'sav';
  const etat = avecDossier ? null : lireEtatListe(p);
  const libelle = etat === null ? null : LIBELLES_SEGMENT[etat.segment];
  return (
    <>
      <EnTete titre="Clientes" phrase="La fiche client Shopify tient lieu de CRM : segments, commandes, dossiers SAV de toutes ses adresses. Rien de personnel n'est gardé." />
      <Recherche variante="page" />
      <Suspense fallback={<Onglets etat={etat} comptes={null} role={role} />}><OngletsComptes etat={etat} role={role} /></Suspense>
      {etat === null ? (
        <Section titre="Clients avec un dossier SAV" id="titre-clients">
          <Suspense fallback={<SqueletteTableau lignes={6} libelle="Lecture des clients" />}><ListeAvecDossier /></Suspense>
        </Section>
      ) : (
        <Section titre={libelle?.titre ?? 'Clients'} id="titre-clients" action={<span className="secondaire">{libelle?.definition}{etat.segment === 'grands_comptes' ? ` (${formaterNombre(SEUIL_GRAND_COMPTE)} €)` : ''}, lu en direct</span>}>
          <Filtres etat={etat} />
          <Suspense key={hrefListe(etat)} fallback={<SqueletteTableau lignes={6} libelle="Lecture de Shopify" />}><ListeSegment etat={etat} /></Suspense>
        </Section>
      )}
    </>
  );
}
