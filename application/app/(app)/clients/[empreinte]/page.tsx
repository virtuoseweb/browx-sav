// Fiche client (docs/application.md §3) : dossiers ouverts puis clos, commandes citées et comptes, depuis la base (tout de suite) ; bloc
// Shopify lu en direct (nom, tags, commandes) à partir des n° cités, en flux (Suspense). L'URL porte l'empreinte, jamais l'adresse.
//
// Lot U5 (docs/ux-equipe.md §3.5) : rôle equipe, la page renvoie vers la fiche Shopify quand la cliente y est trouvée (307, aucun loading.tsx
// au-dessus). La décision lit seulement le client des commandes citées (lireNomsClients, une requête, sans historique perdu avant la
// redirection). Sinon elle s'intitule « Cliente sans compte Shopify » (commande à son adresse, sans compte), « Cliente non retrouvée dans
// Shopify » (recherche faite, rien à son adresse) ou « Cliente » (aucune commande citée, donc aucune recherche ; ou Shopify sans réponse), et ne
// montre que ses demandes (lib/fiche-cliente.ts `issueRecherche`). L'empreinte n'est jamais rendue pour l'équipe : ni texte, ni title, ni
// lien. L'administration garde sa page (empreinte, comptes, commandes citées) et un lien vers la fiche.
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import 'server-only';
import { LiensCommandes, TableDossiers, Tags, empreinteCourte, hrefClientShopify, LienCommande } from '../../../../components/crm.tsx';
import { EnTete, EtatVide, Marqueur, Section, SourceIndisponible, Squelette, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { lireClientShopify, lireNomsClients, lireNomsParIds } from '../../../../lib/lecture-directe.ts';
import type { CommandeAffichee } from '../../../../lib/lecture-directe.ts';
import { statut } from '../../../../lib/libelles.ts';
import { clientParEmpreinte, clientParEmpreintes, estOuvert, lecteurSql } from '../../../../../store/vue-client.ts';
import { retoursDesCommandes } from '../../../../../store/logistique.ts';
import type { RetourDeCommande } from '../../../../../store/logistique.ts';
import { CelluleRetour, RetoursEnCours } from '../../../../components/retour-commande.tsx';
import { compterRetoursEnCours } from '../../../../lib/logistique.ts';
import { RETOUR_FICHE } from '../../../../lib/vocabulaire-logistique.ts';
import { categoriesFormulaireDesDossiers, empreintesReliees, identitesParEmpreintes } from '../../../../../store/identite.ts';
import type { IdentiteLue } from '../../../../../store/identite.ts';
import { IDENTITE } from '../../../../lib/vocabulaire-identite.ts';
import type { DossierResume } from '../../../../../store/vue-client.ts';
import { EnTeteEquipe, ListeDemandes } from '../../../../components/crm.tsx';
import { groupesDesDemandes } from '../../../../lib/demandes-base.ts';
import { comptesDesDemandes, demandesVisibles } from '../../../../lib/demandes-etat.ts';
import { issueRecherche, phraseDemandes } from '../../../../lib/fiche-cliente.ts';
import { intentionsDesDossiers } from '../../../../lib/intentions-dossiers.ts';
import { numeroCommandeValide } from '../../../../../connectors/shopify.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { FICHE_CLIENTE, NAVIGATION, PHRASES } from '../../../../lib/vocabulaire-equipe.ts';
import { SuiviCliente } from '../../../../components/suivi-cliente.tsx';
import { MarquesMarketing } from '../../../../components/marques-marketing.tsx';
import { marquesMarketing } from '../../../../lib/marketing.ts';
import { quand } from '../../../../lib/demandes.ts';
import '../clientes.css';
// Suivi de la cliente (components/suivi-cliente.tsx) : ses lignes ont leurs règles dans la feuille de Demandes, chargée aussi en accès direct.
import '../../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Cliente · SAV Brow.X' };

// Format de hacherDemandeur : HMAC-SHA256 en hexadécimal.
const EMPREINTE = /^[0-9a-f]{64}$/;

function Commandes({ commandes, retours }: { commandes: CommandeAffichee[]; retours: ReadonlyMap<string, readonly RetourDeCommande[]> }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable">
        <caption className="masque">Commandes Shopify de la cliente</caption>
        <thead><tr><th>Commande</th><th>Créée</th><th>Expédition</th><th>Remboursement</th><th>Retours</th><th>{RETOUR_FICHE.colonne} entrepôt</th></tr></thead>
        <tbody>
          {commandes.map((c) => (
            <tr key={c.numero}>
              <td data-libelle="Commande"><LienCommande numero={c.numero} className="code fort" /></td>
              <td data-libelle="Créée" className="code">{dateParis(new Date(c.creeeLe))}</td>
              <td data-libelle="Expédition">{c.annuleeLe ? 'annulée' : <span title={c.statutExpedition}>{statut('expeditionShopify', c.statutExpedition).libelle}</span>}</td>
              <td data-libelle="Remboursement">{c.remboursement ? 'oui' : 'non'}</td>
              <td data-libelle="Retours" className="code">{c.statutsRetours.join(', ') || <Vide />}</td>
              <td data-libelle={`${RETOUR_FICHE.colonne} entrepôt`}><CelluleRetour numero={c.numero} retours={retours.get(c.numero)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type LectureClient = ReturnType<typeof lireClientShopify>;

// Nom de la cliente sous le titre, sur la même lecture Shopify que le bloc du bas (une seule lecture par affichage).
async function NomShopify({ lecture, identite }: { lecture: LectureClient; identite: IdentiteLue | null }) {
  const l = await lecture;
  if (l.etat !== 'ok') return <span className="secondaire">Nom non lu : Shopify indisponible.</span>;
  const c = l.valeur.client;
  // Aucune commande citée à son adresse : le client retrouvé par le passage (adresse, ou nom à confirmer) donne le nom et la fiche.
  if ((c === null || c.nom === null) && identite?.clientShopifyId != null) {
    const id = identite.clientShopifyId;
    const noms = await lireNomsParIds(process.env, [id]);
    const nom = noms.etat === 'ok' ? noms.valeur[id] ?? null : null;
    if (nom !== null) return <span data-nom-client data-retrouve-par={identite.retrouvePar}><span className="fort">{nom}</span>, <Link href={hrefClientShopify(id)}>fiche Shopify</Link>{identite.retrouvePar === 'nom' && <> ({IDENTITE.aConfirmer})</>}</span>;
  }
  if (c === null || c.nom === null) return <span className="secondaire">Nom inconnu : aucune commande citée n&apos;est à son adresse dans Shopify.</span>;
  return <span data-nom-client><span className="fort">{c.nom}</span>{c.id !== null && <>, <Link href={hrefClientShopify(c.id)}>fiche Shopify</Link></>}</span>;
}

async function BlocShopify({ lecture: promesse }: { lecture: LectureClient }) {
  const lecture = await promesse;
  if (lecture.etat !== 'ok') return <SourceIndisponible source="Shopify" lecture={lecture} />;
  const { client, fiches, historique } = lecture.valeur;
  // Retours gardés des commandes listées (RETOURS-FICHE-1202), par le seul n° de commande ; lecture en panne : le tableau sans cette colonne.
  const retours = historique === null || historique.length === 0 ? new Map<string, RetourDeCommande[]>() : await retoursDesCommandes(base().db, historique.map((c) => c.numero)).catch(() => new Map<string, RetourDeCommande[]>());
  return (
    <div className="pile" data-source="shopify">
      <div className="carte">
        {client === null ? (
          <p className="secondaire marge-nulle">Aucune commande citée n&apos;est à l&apos;adresse de cette cliente.</p>
        ) : (
          <dl className="paires-ligne">
            <div><dt>Cliente Shopify</dt><dd className="rangee"><span className="fort">{client.nom ?? 'sans nom'}</span>{client.id !== null && <Link href={hrefClientShopify(client.id)} data-fiche-shopify>fiche Shopify</Link>}</dd></div>
            <div><dt>Commandes</dt><dd>{client.commandes ?? <Vide>inconnu</Vide>}</dd></div>
            <div><dt>Tags</dt><dd><Tags tags={client.tags} /></dd></div>
          </dl>
        )}
        <div className="rangee">
          {fiches.map((f) => (
            <span key={f.numero} className="rangee rangee-serree">
              <span className="code">{f.numero}</span>
              {f.commande === null ? <Marqueur famille="etat-attention">absente de Shopify</Marqueur>
                : f.duClient ? <Marqueur famille="etat-envoi">à son adresse</Marqueur> : <Marqueur famille="etat-attention">autre adresse</Marqueur>}
            </span>
          ))}
        </div>
      </div>
      <RetoursEnCours n={compterRetoursEnCours(retours)} />
      {historique !== null && historique.length > 0 && <Commandes commandes={historique} retours={retours} />}
    </div>
  );
}

// Vue de l'équipe : ses demandes seules, le titre dit ce que la recherche Shopify permet d'affirmer.
// `propres` : ses demandes à cette adresse seule (la recherche Shopify ne cite que ses commandes) ; `dossiers` : avec celles de ses autres adresses
// reliées par son client Shopify (CRM-FICHE-EMPREINTE-RELIEE), `reliees` les empreintes de toutes ses adresses.
async function VueEquipe({ empreinte, propres, dossiers, reliees, maintenant }: { empreinte: string; propres: DossierResume[]; dossiers: DossierResume[]; reliees: string[]; maintenant: Date }) {
  const [identite, categories] = await Promise.all([
    identitesParEmpreintes(base().db, [empreinte]).then((m) => m.get(empreinte) ?? null).catch(() => null),
    categoriesFormulaireDesDossiers(base().db, dossiers.map((d) => d.id)).catch(() => new Map<number, string>()),
  ]);
  const commandes = [...new Set(propres.flatMap((d) => d.commandes))].sort();
  const cherchee = commandes.some((n) => numeroCommandeValide(n) !== null);
  const [lecture, intentions, groupes, marques] = await Promise.all([
    cherchee ? lireNomsClients(process.env, [{ empreinte, numeros: commandes }]) : Promise.resolve(null),
    intentionsDesDossiers(dossiers.map((d) => d.id)), groupesDesDemandes(base().db, dossiers.map((d) => d.id), maintenant),
    marquesMarketing({ empreintes: reliees }), // lot M3 : réponses à un e-mail marketing (module coupé : aucune)
  ]);
  const issue = issueRecherche({ cherchee, lue: lecture?.etat === 'ok', trouve: lecture?.etat === 'ok' ? lecture.valeur[empreinte] : undefined });
  if (issue.genre === 'fiche') redirect(hrefClientShopify(issue.id));
  // Pas de commande citée (ou aucune à son adresse) : le client que le passage a retrouvé par son adresse mène à sa fiche ; retrouvé par son nom, il
  // reste à confirmer, la fiche n'est qu'un lien. Un client qui n'existe plus dans Shopify (supprimé) ne mène nulle part.
  const idRetrouve = identite?.clientShopifyId ?? null;
  const existe = idRetrouve === null ? false : await lireNomsParIds(process.env, [idRetrouve]).then((l) => l.etat === 'ok' && Object.hasOwn(l.valeur, idRetrouve), () => false);
  if (existe && (identite?.retrouvePar === 'adresse' || identite?.retrouvePar === 'commande')) redirect(hrefClientShopify(idRetrouve!));
  const titre = issue.genre === 'sans-compte' ? PHRASES.clienteSansCompte : issue.genre === 'non-retrouvee' ? FICHE_CLIENTE.nonRetrouvee : FICHE_CLIENTE.nonCherchee;
  const phrase = lecture !== null && lecture.etat !== 'ok' ? <SourceIndisponible source="Shopify" lecture={lecture} role="equipe" />
    : existe ? <p className="secondaire marge-nulle">{IDENTITE.fichePossible} <Link href={hrefClientShopify(idRetrouve!)} data-fiche-possible>{IDENTITE.ouvrirFiche}</Link>.</p>
    : <p className="secondaire marge-nulle">{issue.genre === 'sans-compte' ? FICHE_CLIENTE.sansComptePhrase : issue.genre === 'non-retrouvee' ? FICHE_CLIENTE.nonRetrouveePhrase : FICHE_CLIENTE.nonChercheePhrase}</p>;
  const autresAdresses = dossiers.some((d) => d.client !== empreinte);
  const comptes = comptesDesDemandes(dossiers, groupes); // un e-mail ignoré n'y compte pas, comme dans Demandes
  return (
    <>
      <EnTeteEquipe ariane={[{ href: '/clients', libelle: NAVIGATION.clientes }]} titre={titre} courant={titre} phrase={phrase} />
      <Section titre={FICHE_CLIENTE.titreDemandes} id="titre-demandes">
        <div className="carte fc-carte" data-demandes={demandesVisibles(dossiers, groupes).length} data-recherche={issue.genre}>
          <p className="fc-phrase-demandes marge-nulle">{phraseDemandes(comptes, null)}</p>
          {autresAdresses && <p className="secondaire marge-nulle" data-autres-adresses>{FICHE_CLIENTE.autresAdressesIncluses}</p>}
          <MarquesMarketing marques={marques} admin={false} quand={(le) => quand(le, maintenant)} />
          <ListeDemandes demandes={dossiers} maintenant={maintenant} intentions={intentions} groupes={groupes} categories={categories} />
        </div>
      </Section>
      <Suspense fallback={<Squelette lignes={2} hauteur={32} libelle={FICHE_CLIENTE.titreSuivi} />}><SuiviCliente ids={dossiers.map((d) => d.id)} maintenant={maintenant} /></Suspense>
    </>
  );
}

// VUE CLIENT (lot C) : une empreinte valide sans demande (lien gardé, demandes exclues ou retirées) : jamais une page introuvable, un état vide net.
function SansDemande() {
  return (
    <>
      <EnTeteEquipe ariane={[{ href: '/clients', libelle: NAVIGATION.clientes }]} titre={FICHE_CLIENTE.nonCherchee} courant={FICHE_CLIENTE.nonCherchee} />
      <EtatVide action={<Link href="/clients">{NAVIGATION.clientes}</Link>}><span data-sans-demande="">{FICHE_CLIENTE.aucuneDemande}</span></EtatVide>
    </>
  );
}

export default async function Client({ params }: { params: Promise<{ empreinte: string }> }) {
  const empreinte = (await params).empreinte;
  if (!EMPREINTE.test(empreinte)) notFound();
  const propres = await clientParEmpreinte(lecteurSql(base().db), empreinte);
  if (propres.length === 0) return <SansDemande />;
  const maintenant = new Date();
  // CRM-FICHE-EMPREINTE-RELIEE : les autres adresses du même client Shopify (une seule personne sûre, sinon cette adresse seule) ; lecture de la
  // base seule, en échec la fiche se lit à son adresse comme avant.
  const reliees = await empreintesReliees(base().db, empreinte).catch(() => [empreinte]);
  const dossiers = reliees.length > 1 ? await clientParEmpreintes(lecteurSql(base().db), reliees).catch(() => propres) : propres;
  if (((await roleCourant()) ?? 'equipe') === 'equipe') return <VueEquipe empreinte={empreinte} propres={propres} dossiers={dossiers} reliees={reliees} maintenant={maintenant} />;
  const ouverts = dossiers.filter((d) => estOuvert(d, maintenant));
  const clos = dossiers.filter((d) => !estOuvert(d, maintenant));
  const commandes = [...new Set(dossiers.flatMap((d) => d.commandes))].sort();
  // La lecture Shopify garde les commandes de cette adresse seule : celles des autres adresses y seraient marquées « autre adresse ».
  const lecture = lireClientShopify(process.env, empreinte, [...new Set(propres.flatMap((d) => d.commandes))].sort(), maintenant);
  const [identite, marques] = await Promise.all([
    identitesParEmpreintes(base().db, [empreinte]).then((m) => m.get(empreinte) ?? null).catch(() => null),
    marquesMarketing({ empreintes: reliees }),
  ]);
  return (
    <>
      <EnTete
        ariane={[{ href: '/clients?vue=sav', libelle: NAVIGATION.clientes }]}
        titre={<>Cliente <span className="code" title={`Empreinte de l'adresse (HMAC-SHA256) : ${empreinte}`}>{empreinteCourte(empreinte)}</span></>}
        courant={`Cliente ${empreinteCourte(empreinte)}`}
        marqueurs={<Marqueur famille={ouverts.length > 0 ? 'etat-envoi' : 'etat-clos'}>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}</Marqueur>}
        phrase={<Suspense fallback={<span className="secondaire">Lecture du nom dans Shopify</span>}><NomShopify lecture={lecture} identite={identite} /></Suspense>}
      />

      <dl className="paires-ligne carte" aria-label="Synthèse de la cliente">
        <div><dt>Dossiers</dt><dd>{ouverts.length} ouvert{ouverts.length > 1 ? 's' : ''}, {clos.length} clos</dd></div>
        <div><dt>Commandes citées</dt><dd><LiensCommandes numeros={commandes} /></dd></div>
        <div><dt>Décisions</dt><dd>{dossiers.reduce((n, d) => n + d.decisions, 0)}</dd></div>
        <div><dt>Envois</dt><dd>{dossiers.reduce((n, d) => n + d.envois, 0)}</dd></div>
        <div><dt>Tickets</dt><dd>{dossiers.reduce((n, d) => n + d.tickets, 0)}</dd></div>
      </dl>
      {dossiers.some((d) => d.client !== empreinte) && <p className="secondaire" data-autres-adresses>{FICHE_CLIENTE.autresAdressesIncluses}</p>}
      <MarquesMarketing marques={marques} admin quand={(le) => quand(le, maintenant)} />

      <Section titre="Dossiers ouverts" id="titre-ouverts">
        {ouverts.length === 0 ? <EtatVide variante="ligne">Aucun dossier ouvert.</EtatVide> : <TableDossiers dossiers={ouverts} maintenant={maintenant} sansClient legende="Dossiers ouverts de la cliente" />}
      </Section>
      <Suspense fallback={<Squelette lignes={2} hauteur={32} libelle={FICHE_CLIENTE.titreSuivi} />}><SuiviCliente ids={dossiers.map((d) => d.id)} maintenant={maintenant} /></Suspense>
      <Section titre="Dossiers clos" id="titre-clos">
        {clos.length === 0 ? <EtatVide variante="ligne">Aucun dossier clos.</EtatVide> : <TableDossiers dossiers={clos} maintenant={maintenant} sansClient legende="Dossiers clos de la cliente" />}
      </Section>
      <Section titre="Shopify" id="titre-shopify" action={<span className="secondaire">lu en direct</span>}>
        <Suspense fallback={<Squelette lignes={3} hauteur={32} libelle="Lecture de Shopify" />}><BlocShopify lecture={lecture} /></Suspense>
      </Section>
    </>
  );
}
