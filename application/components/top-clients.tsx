// Tableau « meilleurs clients » de Mes chiffres (lot « Listes ») : colonnes avec leur unité, panier moyen, colonne du tri en vue (aria-sort et
// encre), lien « Voir toute la liste » vers /clients avec le même tri. Composant sans état ; la lecture se fait dans la page.
import Link from 'next/link';
import type { Tri } from '../../connectors/shopify.ts';
import { Vide } from '../lib/affichage.tsx';
import { hrefListe, lireEtatListe } from '../lib/business.ts';
import type { LigneSegment } from '../lib/lecture-directe.ts';
import { LISTES } from '../lib/vocabulaire-listes.ts';
import { formaterCentimes, formaterMontant, hrefClientShopify } from './crm.tsx';

export function TopClients({ lignes, tri, titre }: { lignes: LigneSegment[]; tri: Tri; titre: string }) {
  const entete = (t: Tri): { className: string; 'aria-sort'?: 'descending' } => (tri === t ? { className: 'nombre tri-actif', 'aria-sort': 'descending' } : { className: 'nombre' });
  const cellule = (t: Tri): string => (tri === t ? 'nombre tri-actif' : 'nombre');
  return (
    <>
      <div className="tableau-cadre">
        <table className="empilable compacte" data-top={tri}>
          <caption className="masque">{titre}</caption>
          <thead>
            <tr>
              <th className="nombre">{LISTES.colRang}</th>
              <th>{LISTES.colClient}</th>
              <th {...entete('commandes')}>{LISTES.colCommandes}</th>
              <th {...entete('depense')}>{LISTES.colDepense}</th>
              <th className="nombre">{LISTES.colPanier}</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((c, i) => (
              <tr key={c.id} data-client={c.id}>
                <td data-libelle="Rang" data-rang="1" className="nombre code">{i + 1}</td>
                <td data-libelle="Client" data-rang="1" className="td-souple"><Link href={hrefClientShopify(c.id)} className="fort">{c.nom ?? 'sans nom'}</Link></td>
                <td data-libelle={LISTES.colCommandes} data-rang="2" className={cellule('commandes')} data-valeur="commandes">{c.commandes ?? <Vide>inconnu</Vide>}</td>
                <td data-libelle={LISTES.colDepense} data-rang="2" className={cellule('depense')} data-valeur="depense">{c.depense === null ? <Vide>inconnu</Vide> : formaterMontant(c.depense.montant, c.depense.devise)}</td>
                <td data-libelle={LISTES.colPanier} data-rang="2" className="nombre" data-valeur="panier">{c.panier === null || c.depense === null ? <Vide>inconnu</Vide> : formaterCentimes(c.panier, c.depense.devise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="lien-liste" data-voir-toute={tri}><Link href={hrefListe({ ...lireEtatListe({}), tri })}>{LISTES.voirToute}</Link></p>
    </>
  );
}
