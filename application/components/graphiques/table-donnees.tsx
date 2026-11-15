// Table équivalente d'un graphique (lot G) : sous la figure, repliée, mêmes nombres formatés que le dessin (le modèle les fournit déjà formatés).
// `<details><summary>Voir les chiffres</summary><table>` avec légende, en-têtes de colonne et de ligne. Une valeur absente arrive déjà en « – ».
import './graphiques.css';

export interface TableDonneesProps { legende: string; colonnes: readonly string[]; lignes: readonly { libelle: string; cellules: readonly (string | null)[] }[] }

export function TableDonnees({ legende, colonnes, lignes }: TableDonneesProps) {
  return (
    <details className="graph-table">
      <summary>Voir les chiffres</summary>
      <div className="graph-table-defile">
        <table>
          <caption>{legende}</caption>
          <thead>
            <tr>
              <th scope="col"><span className="graph-sr">Ligne</span></th>
              {colonnes.map((c, j) => <th scope="col" key={`c${j}`}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l, i) => (
              <tr key={`l${i}`}>
                <th scope="row">{l.libelle}</th>
                {l.cellules.map((c, i) => <td key={i}>{c ?? '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
