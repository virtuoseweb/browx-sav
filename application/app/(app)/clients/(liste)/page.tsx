// Clients (docs/application.md §3) : la fiche client Shopify tient lieu de CRM. Liste des clients Shopify par segment (lot L17 :
// customerSegmentMembers, total exact, tri par en-tête, filtres en liste blanche dans l'URL, pagination par curseur), avec leurs dossiers
// SAV joints par l'empreinte de leur adresse ; vue « avec un dossier SAV » tirée de la base, enrichie du nom Shopify. Shopify indisponible :
// la liste de la base reste lisible, par empreinte. Nom et adresse ne vivent que le temps du rendu ; la recherche reste en POST.
//
// Lot « Listes » : taille de page au choix (25, 50, 100, dans la limite de lecture), « Page X sur Y » calculé du total exact, Première / Précédente /
// Suivante / Dernière, colonnes avec leur unité et panier moyen (lib/pages-liste.ts, lecture par curseurs gardés en mémoire du processus).
//
// Lot U5 (docs/ux-equipe.md §3.4) : le carnet, pour les deux rôles depuis CARNET-COMMUN-1223 (l'équipe et l'administration partagent un compte ; la
// liste technique, avec identifiants, est retirée). Groupes (segments) en mots d'équipe, filtre « Dernière commande », lignes nom,
// commandes, montant total, dernière commande ; aucune empreinte, aucun identifiant ; la vue « avec un dossier SAV » (faite d'empreintes),
// la lecture de secours par la base et les filtres chiffrés restent à l'administration (« Détails techniques », replié). Clientes par page au choix, les mêmes à toutes les largeurs (le serveur ignore la largeur de l'écran) ; au téléphone,
// une carte par cliente (clientes.css). « Préparer un e-mail à ce groupe » n'apparaît qu'avec la page E-mails clientes (EMAILS_PRETE, lot U6).
import Link from 'next/link';
import { Suspense } from 'react';
import { lectureChiffres, lectureGardee } from '../../../../lib/lecture-gardee-serveur.ts';
import 'server-only';
import { GroupeIllisible, empreinteCourte, formaterCentimes, formaterMontant, formaterNombre, hrefClient, hrefClientShopify } from '../../../../components/crm.tsx';
import { EnTete, EtatVide, SourceIndisponible, SqueletteTableau, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { hrefListe, lireEtatListe, premierePage } from '../../../../lib/business.ts';
import type { EtatListe } from '../../../../lib/business.ts';
import { etatsParEmpreintes } from '../../../../lib/demandes-base.ts';
import { COMPTES_VIDES } from '../../../../lib/demandes-etat.ts';
import { lireComptesSegments, lireNomsClients, lireSegmentPage } from '../../../../lib/lecture-directe.ts';
import type { NomDeClient } from '../../../../lib/lecture-directe.ts';
import { avecIdentites } from '../../../../lib/noms-clients.ts';
import { CadreCarnet, LegendeCarnet } from '../../../../components/carnet-equipe.tsx';
import { Pagination } from '../../../../components/pagination-liste.tsx';
import { TAILLE_PAGE_DEFAUT } from '../../../../lib/pages-liste.ts';
import { LISTES, totalGroupe } from '../../../../lib/vocabulaire-listes.ts';
import { EMAILS_PRETE, roleCourant } from '../../../../lib/role.ts';
import type { Role } from '../../../../lib/role.ts';
import { ECHANGES, FICHE_CLIENTE, PERIODES_DERNIERE_LIBELLES, SEGMENTS_EQUIPE, bilanEtat } from '../../../../lib/vocabulaire-equipe.ts';
import { dateCourte } from '../../../../lib/fiche-cliente.ts';
import { hrefDemandesParCliente } from '../../../../lib/echanges-cliente.ts';
import '../clientes.css';
import '../listes.css';
import { SEGMENTS } from '../../../../../connectors/shopify.ts';
import type { Segment, Tri } from '../../../../../connectors/shopify.ts';
import { lecteurSql, resumeParEmpreintes } from '../../../../../store/vue-client.ts';
import type { ClientActif } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clientes · SAV Brow.X' };

const NB_CLIENTS = 50;

type Parametres = Record<string, string | string[] | undefined>;

// Onglets de segments, soulignés, avec le compteur exact de chaque segment (sans les filtres) ; « ? » si ce compteur n'a pas été lu.
// Les groupes en mots d'équipe (Toutes, Fidèles, À relancer…) pour les deux rôles ; la vue par empreinte est dans « Détails techniques ».
function Onglets({ etat, comptes }: { etat: EtatListe | null; comptes: Partial<Record<Segment, number | null>> | null }) {
  return (
    <nav className="onglets onglets-soulignes" aria-label="Groupes de clientes">
      {SEGMENTS.map((s) => {
        const n = comptes?.[s];
        return (
          <Link key={s} href={hrefListe(premierePage({ ...(etat ?? lireEtatListe({})), segment: s }))} className="onglet" aria-current={etat?.segment === s ? 'page' : undefined} data-segment={s} title={SEGMENTS_EQUIPE[s]?.definition}>
            {SEGMENTS_EQUIPE[s]?.titre ?? s}
            {comptes !== null && <span className="onglet-compte" data-compte={s}>{n === null || n === undefined ? '?' : formaterNombre(n)}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

async function OngletsComptes({ etat }: { etat: EtatListe | null }) {
  const l = await lectureChiffres(`comptes:${SEGMENTS.join()}`, () => lireComptesSegments(process.env, SEGMENTS));
  return <Onglets etat={etat} comptes={l.etat === 'ok' ? l.valeur : Object.fromEntries(SEGMENTS.map((s) => [s, null]))} />;
}

// Carnet, commun aux deux rôles : une ligne par cliente (nom, commandes, montant total, panier moyen, dernière commande), triable par en-tête ; au téléphone, une carte.
async function Carnet({ etat, role }: { etat: EtatListe; role: Role }) {
  const demande = { segment: etat.segment, filtres: etat.filtres, tri: etat.tri, inverse: etat.inverse, apres: etat.apres, taille: etat.taille, page: etat.page };
  const lecture = await lectureGardee('liste', `segment:${JSON.stringify(demande)}`, () => lireSegmentPage(process.env, demande));
  if (lecture.etat !== 'ok') return <GroupeIllisible groupe={SEGMENTS_EQUIPE[etat.segment]?.titre ?? etat.segment} href={hrefListe(etat)} lecture={lecture} role={role} />;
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
          <LegendeCarnet etat={etat} />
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
    <form className="filtres carnet-filtres" method="get" action="/clients" aria-label="Filtres de la liste">
      {etat.segment !== 'acheteurs' && <input type="hidden" name="segment" value={etat.segment} />}
      {etat.tri !== 'depense' && <input type="hidden" name="tri" value={etat.tri} />}
      {!etat.inverse && <input type="hidden" name="sens" value="asc" />}
      {etat.taille !== TAILLE_PAGE_DEFAUT && <input type="hidden" name="taille" value={etat.taille} />}
      <label className="filtre filtre-demi"><span className="caption secondaire">Commandes au moins</span>
        <input className="champ champ-filtre" type="number" name="cmin" min={1} max={100000} step={1} inputMode="numeric" defaultValue={f.commandesMin} /></label>
      <label className="filtre filtre-demi"><span className="caption secondaire">Dépensé au moins (€)</span>
        <input className="champ champ-filtre" type="number" name="dmin" min={1} max={10000000} step={1} inputMode="numeric" defaultValue={f.depenseMin} /></label>
      <label className="filtre"><span className="caption secondaire">Dernière commande</span>
        <select className="champ champ-filtre" name="derniere" defaultValue={f.derniere ?? ''}>
          <option value="">toutes</option>
          {Object.entries(PERIODES_DERNIERE_LIBELLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <button type="submit" className="bouton bouton-secondaire">Filtrer</button>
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

// Administration seule, repliée (CARNET-COMMUN-1223) : les filtres chiffrés, dits en clair dans le carnet une fois posés, et la vue par empreinte.
function DetailsTechniques({ etat }: { etat: EtatListe }) {
  return (
    <details className="dm-details" data-details-techniques>
      <summary className="dm-details-resume"><span className="fort">Détails techniques</span><span className="secondaire">filtres chiffrés et empreintes</span></summary>
      <div className="dm-details-corps">
        <Filtres etat={etat} />
        <p className="marge-nulle"><Link href="/clients?vue=sav">Clientes avec un dossier SAV, par empreinte</Link></p>
      </div>
    </details>
  );
}

export default async function Clients({ searchParams }: { searchParams: Promise<Parametres> }) {
  const p = await searchParams;
  const role = (await roleCourant()) ?? 'equipe';
  if (role === 'admin' && p.vue === 'sav') {
    return (
      <>
        <EnTete ariane={[{ href: '/clients', libelle: FICHE_CLIENTE.titreCarnet }]} courant="Avec un dossier SAV" titre="Clientes avec un dossier SAV" />
        <Suspense fallback={<SqueletteTableau lignes={6} libelle="Lecture des clients" />}><ListeAvecDossier /></Suspense>
      </>
    );
  }
  const etat = lireEtatListe(p);
  return (
    <>
      <EnTete titre={FICHE_CLIENTE.titreCarnet} />
      <Suspense fallback={<Onglets etat={etat} comptes={null} />}><OngletsComptes etat={etat} /></Suspense>
      <CadreCarnet etat={etat} emailsPrete={EMAILS_PRETE}>
        <Suspense key={hrefListe(etat)} fallback={<SqueletteTableau lignes={8} libelle="Lecture du carnet" />}><Carnet etat={etat} role={role} /></Suspense>
      </CadreCarnet>
      <p className="caption secondaire" data-lien-demandes-par-cliente><Link href={hrefDemandesParCliente()}>{ECHANGES.demandesParCliente}</Link></p>
      {role === 'admin' && <DetailsTechniques etat={etat} />}
    </>
  );
}
