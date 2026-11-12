// File des e-mails (phase 5) : décisions du routeur, les plus récentes d'abord, filtrées par paramètres d'URL (listes fermées, jamais une
// donnée personnelle). Lecture seule : store/tableau.ts, requeteFile.
import { ROUTES } from '../../../../core/route/types.ts';
import { FLUX } from '../../../../store/db.ts';
import { PAR_PAGE, PERIODES, requeteFile } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, Pagination, TableauDecisions } from '../../../lib/affichage.tsx';
import { LIBELLE_PERIODE, chaineFile, filtresDe, lireParametresFile } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'File des e-mails · SAV Brow.X' };

export default async function File({ searchParams }: { searchParams: Promise<Recherche> }) {
  const p = lireParametresFile(await searchParams);
  const lignes = await requeteFile(base().db, filtresDe(p, new Date()), p.avant, PAR_PAGE);
  const suivante = lignes.length === PAR_PAGE ? `/file?${chaineFile(p, lignes.at(-1)!.id)}` : null;
  return (
    <>
      <EnTete titre="File des e-mails" phrase="Chaque e-mail décidé : classification A et B, route, motif, modèle prévu et état de l'envoi." />
      <form className="filtres" method="get" action="/file" aria-label="Filtres">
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
            {FLUX.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">Route</span>
          <select name="route" defaultValue={p.route ?? ''} className="champ champ-filtre">
            <option value="">toutes</option>
            {ROUTES.map((x) => <option key={x} value={x}>{x}</option>)}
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
      {lignes.length === 0 ? (
        <EtatVide>Aucune décision pour ces filtres.</EtatVide>
      ) : (
        <TableauDecisions lignes={lignes} legende="Décisions, les plus récentes d'abord" />
      )}
      <Pagination premiere={p.avant === null ? null : `/file?${chaineFile(p)}`} suivante={suivante} />
    </>
  );
}
