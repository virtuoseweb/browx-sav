// Liste des dossiers (docs/application.md §3) : ouverts d'abord, puis plus récents ; filtres flux et état en paramètres d'URL (aucune
// donnée client : une clé de flux et un état). Base seule, rendue côté serveur.
import Link from 'next/link';
import { base } from '../../../../lib/base.ts';
import { TableDossiersNommes } from '../../../../components/dossiers-nommes.tsx';
import { EnTete, EtatVide, Section } from '../../../../lib/affichage.tsx';
import { libelleFlux, statut } from '../../../../lib/libelles.ts';
import { ETATS_FIL } from '../../../../../store/schema.ts';
import { LIMITE_LISTE, filtreDossiers, lecteurSql, listeDossiers, pageDeListe } from '../../../../../store/vue-client.ts';
import type { FiltreDossiers } from '../../../../../store/vue-client.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dossiers · SAV Brow.X' };

// Lien d'une page de la liste : les filtres en cours sont gardés.
function hrefPage(f: FiltreDossiers, page: number): string {
  const p = new URLSearchParams();
  if (f.flux !== null) p.set('flux', f.flux);
  if (f.etat !== null) p.set('etat', f.etat);
  if (page > 1) p.set('page', String(page));
  const q = p.toString();
  return q === '' ? '/dossiers' : `/dossiers?${q}`;
}

export default async function Dossiers({ searchParams }: { searchParams: Promise<{ flux?: string | string[]; etat?: string | string[]; page?: string | string[] }> }) {
  const parametres = await searchParams;
  const filtre = filtreDossiers(parametres);
  const page = pageDeListe(parametres.page);
  const maintenant = new Date();
  const l = lecteurSql(base().db);
  const [{ dossiers: liste, suivante }, flux] = await Promise.all([listeDossiers(l, filtre, maintenant, page), l.fluxConnus()]);
  const premier = (page - 1) * LIMITE_LISTE + 1;
  return (
    <>
      <EnTete
        titre="Dossiers"
        phrase={<>Ouverts d&apos;abord. Un dossier est clos par son état ou après 30 jours sans message. Agir sur une sélection : <Link href="/campagnes">campagnes</Link>.</>}
      />

      <form className="filtres" method="get" aria-label="Filtres">
        <label className="filtre">
          <span className="caption-mono secondaire">Flux</span>
          <select name="flux" defaultValue={filtre.flux ?? ''} className="champ champ-filtre">
            <option value="">Tous</option>
            {flux.map((f) => <option key={f} value={f}>{libelleFlux(f)}</option>)}
          </select>
        </label>
        <label className="filtre">
          <span className="caption-mono secondaire">État</span>
          <select name="etat" defaultValue={filtre.etat ?? ''} className="champ champ-filtre">
            <option value="">Tous</option>
            <option value="ouverts">Ouverts</option>
            <option value="clos">Clos</option>
            <optgroup label="État du fil">
              {ETATS_FIL.map((e) => <option key={e} value={e}>{statut('dossier', e).libelle}</option>)}
            </optgroup>
          </select>
        </label>
        <button type="submit" className="bouton bouton-principal">Filtrer</button>
      </form>

      <Section
        titre={page === 1 && !suivante ? `${liste.length} dossier${liste.length > 1 ? 's' : ''}` : liste.length === 0 ? `Page ${page}` : `Dossiers ${premier} à ${premier + liste.length - 1}`}
        id="titre-liste"
      >
        {liste.length === 0
          ? <EtatVide variante="ligne">{page === 1 ? 'Aucun dossier pour ces filtres.' : 'Aucun dossier sur cette page.'}</EtatVide>
          : <TableDossiersNommes dossiers={liste} maintenant={maintenant} legende="Dossiers, ouverts d'abord puis les plus récents" />}
        {(page > 1 || suivante) && (
          <nav className="pagination" aria-label="Pages de la liste">
            {page > 1 && <Link className="bouton bouton-secondaire" href={hrefPage(filtre, page - 1)}>Page précédente</Link>}
            <span className="code secondaire">page {page}</span>
            {suivante && <Link className="bouton bouton-secondaire" href={hrefPage(filtre, page + 1)}>Page suivante</Link>}
          </nav>
        )}
      </Section>
    </>
  );
}
