// File des e-mails (phase 5) : décisions du routeur, les plus récentes d'abord, filtrées par paramètres d'URL (listes fermées, jamais une
// donnée personnelle). Lecture seule : store/tableau.ts, requeteFile. Motif et règle viennent d'un nœud du canvas (graphe du routeur) :
// ils restent posés quand on change les autres filtres, avec origine=routeur (sans les exceptions de l'exécuteur des envois, comme les
// compteurs du canvas), et un lien les retire.
// Lot L16 : catégories en tête (puces cliquables avec leur compte, mêmes filtres sauf la catégorie), filtres intention, exclusion et client, et
// la catégorie de vue « écartés » (table `ecartes`, e-mails jamais passés au routeur : ni décision, ni corps, ni adresse).
import Link from 'next/link';
import { INTENTIONS, ROUTES } from '../../../../core/route/types.ts';
import { CATEGORIES, CATEGORIE_ECARTES, EXCLUSIONS } from '../../../../store/categories.ts';
import { FLUX } from '../../../../store/db.ts';
import { CLIENTS, PAR_PAGE, PERIODES, requeteCompteEcartes, requeteComptesCategories, requeteEcartes, requeteFile } from '../../../../store/tableau.ts';
import '../../../components/canvas.css';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { EnTete, EtatVide, Motif, Pagination, TableauDecisions, dateParis } from '../../../lib/affichage.tsx';
import { LIBELLE_CLIENT, LIBELLE_EXCLUSION, LIBELLE_RAISON_ECART, LIBELLE_ROUTE, categorieAffichee, libelleFlux, libelleIntention } from '../../../lib/libelles.ts';
import { LIBELLE_PERIODE, chaineFile, filtresDe, lireParametresFile } from '../../../lib/filtres.ts';
import type { ParametresFile, Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'File des e-mails · SAV Brow.X' };

export default async function File({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const p = lireParametresFile(await searchParams);
  const { db } = base();
  const filtres = filtresDe(p, new Date());
  const ecartes = p.categorie === CATEGORIE_ECARTES;
  const [comptes, [compteEcartes], lignes, lignesEcartees] = await Promise.all([
    requeteComptesCategories(db, filtres),
    requeteCompteEcartes(db, filtres.depuis),
    ecartes ? Promise.resolve([]) : requeteFile(db, filtres, p.avant, PAR_PAGE),
    ecartes ? requeteEcartes(db, filtres.depuis, p.avant, PAR_PAGE) : Promise.resolve([]),
  ]);
  const derniere = ecartes ? lignesEcartees.at(-1)?.id : lignes.at(-1)?.id;
  const suivante = (ecartes ? lignesEcartees.length : lignes.length) === PAR_PAGE ? `/file?${chaineFile(p, derniere!)}` : null;
  return (
    <>
      <EnTete titre="File des e-mails" phrase="Chaque e-mail reçu, trié par catégorie : ce qu'il demande, la réponse prévue et l'état de l'envoi. Les écartés n'ont pas été lus par le routeur. Le code du motif et le fil sont en infobulle." />
      {(p.motif !== null || p.regle !== null || p.routeur) && (
        <p className="rangee marge-nulle canvas-filtre-noeud">
          <span className="caption-mono secondaire">Nœud du canvas</span>
          {p.motif !== null && <Motif motif={p.motif} />}
          {p.regle !== null && <span className="code secondaire" title="Règle du routeur">{p.regle}</span>}
          {p.routeur && <span className="caption secondaire">décisions du routeur seulement</span>}
          <Link href={`/file?${chaineFile({ ...p, motif: null, regle: null, routeur: false })}`}>Retirer</Link>
        </p>
      )}
      <Categories p={p} comptes={new Map(comptes.map((c) => [c.categorie, c.n]))} ecartes={compteEcartes?.n ?? 0} />
      <form className="filtres" method="get" action="/file" aria-label="Filtres">
        {p.categorie !== null && <input type="hidden" name="categorie" value={p.categorie} />}
        {p.motif !== null && <input type="hidden" name="motif" value={p.motif} />}
        {p.regle !== null && <input type="hidden" name="regle" value={p.regle} />}
        {p.routeur && <input type="hidden" name="origine" value="routeur" />}
        <label className="filtre">
          <span className="caption-mono secondaire">Période</span>
          <select name="periode" defaultValue={p.periode} className="champ champ-filtre">
            {PERIODES.map((x) => <option key={x} value={x}>{LIBELLE_PERIODE[x]}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Flux</span>
          <select name="flux" defaultValue={p.flux ?? ''} className="champ champ-filtre">
            <option value="">tous</option>
            {FLUX.map((x) => <option key={x} value={x}>{libelleFlux(x)}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Route</span>
          <select name="route" defaultValue={p.route ?? ''} className="champ champ-filtre">
            <option value="">toutes</option>
            {ROUTES.map((x) => <option key={x} value={x}>{LIBELLE_ROUTE[x]}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Intention</span>
          <select name="intention" defaultValue={p.intention ?? ''} className="champ champ-filtre">
            <option value="">toutes</option>
            {INTENTIONS.map((x) => <option key={x} value={x}>{libelleIntention(x) ?? x}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Exclusion</span>
          <select name="exclusion" defaultValue={p.exclusion ?? ''} className="champ champ-filtre">
            <option value="">toutes</option>
            {EXCLUSIONS.map((x) => <option key={x} value={x}>{LIBELLE_EXCLUSION[x] ?? x}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Client</span>
          <select name="client" defaultValue={p.client ?? ''} className="champ champ-filtre">
            <option value="">tous</option>
            {CLIENTS.map((x) => <option key={x} value={x}>{LIBELLE_CLIENT[x]}</option>)}
          </select>
        </label>
        <label className="filtre-case">
          <input type="checkbox" name="exception" value="oui" defaultChecked={p.exception} />
          <span>En exception</span>
        </label>
        <label className="filtre-case">
          <input type="checkbox" name="urgente" value="oui" defaultChecked={p.urgente} />
          <span>Urgente</span>
        </label>
        <button type="submit" className="bouton bouton-principal">Filtrer</button>
      </form>
      {ecartes ? (
        lignesEcartees.length === 0 ? (
          <EtatVide>Aucun e-mail écarté sur cette période.</EtatVide>
        ) : (
          <div className="tableau-cadre">
            <table className="empilable">
              <caption className="masque">E-mails écartés avant le routeur, les plus récents d'abord</caption>
              <thead><tr><th>Vu le</th><th>Raison</th><th>Fil</th></tr></thead>
              <tbody>
                {lignesEcartees.map((e) => (
                  <tr key={e.id} data-ecarte={e.id}>
                    <td data-libelle="Vu le" className="code td-date">{dateParis(e.vuLe)}</td>
                    <td data-libelle="Raison">{LIBELLE_RAISON_ECART[e.raison] ?? e.raison}</td>
                    <td data-libelle="Fil" className="code" title={`message ${e.messageGmail}`}>{e.filId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : lignes.length === 0 ? (
        <EtatVide>Aucune décision pour ces filtres.</EtatVide>
      ) : (
        <TableauDecisions lignes={lignes} legende="Décisions, les plus récentes d'abord" />
      )}
      <Pagination premiere={p.avant === null ? null : `/file?${chaineFile(p)}`} suivante={suivante} />
    </>
  );
}

// Puces des catégories : « toutes » puis chaque catégorie qui a des e-mails (ou la catégorie choisie), puis les écartés. Le compte suit les autres
// filtres de la page (période, flux, route…), jamais la catégorie elle-même ; celui des écartés suit la période seule (ce ne sont pas des décisions).
function Categories({ p, comptes, ecartes }: { p: ParametresFile; comptes: Map<string, number>; ecartes: number }) {
  const lien = (categorie: string | null) => `/file?${chaineFile({ ...p, categorie })}`;
  const total = [...comptes.values()].reduce((a, b) => a + b, 0);
  const visibles = CATEGORIES.filter((c) => (comptes.get(c) ?? 0) > 0 || p.categorie === c);
  return (
    <nav className="onglets categories" aria-label="Catégories">
      <Link href={lien(null)} className="onglet" aria-current={p.categorie === null ? 'page' : undefined}>
        Toutes<span className="compte-categorie" data-compte="toutes">{total}</span>
      </Link>
      {visibles.map((c) => (
        <Link key={c} href={lien(c)} className="onglet" aria-current={p.categorie === c ? 'page' : undefined} data-categorie={c}>
          {categorieAffichee(c).libelle}<span className="compte-categorie" data-compte={c}>{comptes.get(c) ?? 0}</span>
        </Link>
      ))}
      <Link href={lien(CATEGORIE_ECARTES)} className="onglet" aria-current={p.categorie === CATEGORIE_ECARTES ? 'page' : undefined} data-categorie={CATEGORIE_ECARTES}
        title="E-mails jamais passés au routeur : fil vide, notre adresse, rebond, réponse automatique">
        {categorieAffichee(CATEGORIE_ECARTES).libelle}<span className="compte-categorie" data-compte={CATEGORIE_ECARTES}>{ecartes}</span>
      </Link>
    </nav>
  );
}
