// Passages (phase 5) : liste paginée, hors rejeu, les plus récents d'abord. Lecture seule : store/tableau.ts, requetePassages.
import Link from 'next/link';
import { PAR_PAGE, requetePassages } from '../../../../../store/tableau.ts';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { EnTete, EtatVide, ModeMarqueur, Pagination, StatutPassageMarqueur, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { libelleErreurPassage } from '../../../../lib/journal-reglages.ts';
import { lireId } from '../../../../lib/filtres.ts';
import type { Recherche } from '../../../../lib/filtres.ts';

export const metadata = { title: 'Passages · SAV Brow.X' };

const compte = (c: Record<string, number> | null, cle: string): number => c?.[cle] ?? 0;

// Durée d'un passage clos, en minutes et secondes.
function duree(debut: Date, fin: Date | null): string {
  if (fin === null) return 'en cours';
  const s = Math.max(0, Math.round((fin.getTime() - debut.getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

export default async function Passages({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const avant = lireId((await searchParams).avant);
  const passages = await requetePassages(base().db, avant, PAR_PAGE);
  return (
    <>
      <EnTete titre="Passages" phrase="Chaque exécution du service, planifiée ou manuelle, avec ses comptes. Les rejeux n'y figurent pas." />
      {passages.length === 0 ? (
        <EtatVide>Aucun passage enregistré.</EtatVide>
      ) : (
        <div className="tableau-cadre">
          <table className="empilable tableau-passages">
            <caption className="masque">Passages, les plus récents d&apos;abord</caption>
            <thead>
              <tr>
                <th>N°</th><th>Début</th><th>Durée</th><th>Statut</th><th>Mode</th><th>Origine</th>
                <th className="nombre">Fils listés</th><th className="nombre">Décisions</th><th className="nombre">Exceptions</th><th>Erreur</th>
              </tr>
            </thead>
            <tbody>
              {passages.map((p) => (
                <tr key={p.id} data-passage={p.id}>
                  <td data-libelle="N°" className="tp-num"><Link href={`/passages/${p.id}`} className="code">n°&nbsp;{p.id}</Link></td>
                  <td data-libelle="Début" className="code tp-debut">{dateParis(p.debut)}</td>
                  <td data-libelle="Durée" className="nombre tp-duree">{duree(p.debut, p.fin)}</td>
                  <td data-libelle="Statut" className="tp-etat"><StatutPassageMarqueur statut={p.statut} /></td>
                  <td data-libelle="Mode" className="tp-etat"><ModeMarqueur mode={p.mode} comptes={p.comptes} /></td>
                  <td data-libelle="Origine" className="secondaire tp-origine">{p.comptes?.manuels_seulement || p.comptes?.fil_seulement || p.comptes?.campagne_seulement ? 'application' : p.planifie ? 'planifié' : 'manuel'}</td>
                  <td data-libelle="Fils listés" className="nombre tp-compte">{compte(p.comptes, 'fils_listes')}</td>
                  <td data-libelle="Décisions" className="nombre tp-compte">{compte(p.comptes, 'decisions')}</td>
                  <td data-libelle="Exceptions" className="nombre tp-compte">{compte(p.comptes, 'aujourdhui_exception')}</td>
                  <td data-libelle="Erreur" className="tp-erreur">{p.erreur ? <span title={p.erreur}>{libelleErreurPassage(p.erreur)}</span> : <Vide>aucune</Vide>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination premiere={avant === null ? null : '/passages'} suivante={passages.length === PAR_PAGE ? `/passages?avant=${passages.at(-1)!.id}` : null} />
    </>
  );
}
