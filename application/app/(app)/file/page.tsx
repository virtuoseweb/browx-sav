// File des e-mails (phase 5) : décisions du routeur, les plus récentes d'abord, filtrées par paramètres d'URL (listes fermées, jamais une
// donnée personnelle). Lecture seule : store/tableau.ts, requeteFile. Motif et règle viennent d'un nœud du canvas (graphe du routeur) :
// ils restent posés quand on change les autres filtres, avec origine=routeur (sans les exceptions de l'exécuteur des envois, comme les
// compteurs du canvas), et un lien les retire.
import Link from 'next/link';
import { ROUTES } from '../../../../core/route/types.ts';
import { FLUX } from '../../../../store/db.ts';
import { PAR_PAGE, PERIODES, requeteFile } from '../../../../store/tableau.ts';
import '../../../components/canvas.css';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, Motif, Pagination, TableauDecisions } from '../../../lib/affichage.tsx';
import { LIBELLE_ROUTE, libelleFlux } from '../../../lib/libelles.ts';
import { LIBELLE_PERIODE, chaineFile, filtresDe, lireParametresFile } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'File des e-mails · SAV Brow.X' };

export default async function File({ searchParams }: { searchParams: Promise<Recherche> }) {
  const p = lireParametresFile(await searchParams);
  const lignes = await requeteFile(base().db, filtresDe(p, new Date()), p.avant, PAR_PAGE);
  const suivante = lignes.length === PAR_PAGE ? `/file?${chaineFile(p, lignes.at(-1)!.id)}` : null;
  return (
    <>
      <EnTete titre="File des e-mails" phrase="Chaque e-mail décidé : ce qu'il demande, la réponse prévue et l'état de l'envoi. Le code du motif et le fil sont en infobulle." />
      {(p.motif !== null || p.regle !== null || p.routeur) && (
        <p className="rangee marge-nulle canvas-filtre-noeud">
          <span className="caption-mono secondaire">Nœud du canvas</span>
          {p.motif !== null && <Motif motif={p.motif} />}
          {p.regle !== null && <span className="code secondaire" title="Règle du routeur">{p.regle}</span>}
          {p.routeur && <span className="caption secondaire">décisions du routeur seulement</span>}
          <Link href={`/file?${chaineFile({ ...p, motif: null, regle: null, routeur: false })}`}>Retirer</Link>
        </p>
      )}
      <form className="filtres" method="get" action="/file" aria-label="Filtres">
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
