// Tableaux des écrans « Stocks » et « Colis revenus » (STOCKS-RETOURS-1202) : composants serveur, aucune lecture de la base ici. Tableaux empilables
// au téléphone (docs/design.md §7 : chaque cellule porte son libellé), marqueurs d'état de la famille commune, lots dépliables comme les détails des
// fiches de remboursement (<details>).
import Link from 'next/link';
import { Marqueur, dateParis } from '../lib/affichage.tsx';
import { adresseFicheProduit, articlesDuRetour, lectureAncienne, pastilleStock } from '../lib/logistique.ts';
import type { RetourEcran, StockLu } from '../lib/logistique.ts';
import { texteSurPourEquipe } from '../lib/mots-equipe.ts';
import { COLIS_REVENUS, LECTURE, STOCKS } from '../lib/vocabulaire-logistique.ts';
import { LienCommande } from './crm.tsx';
import { MarqueurRetour } from './marqueur-retour.tsx';

const nombre = (n: number | null): string => (n === null ? STOCKS.inconnu : n.toLocaleString('fr-FR'));

export function DerniereLecture({ luLe, maintenant }: { luLe: Date | null; maintenant: Date }) {
  if (luLe === null) return <p className="secondaire marge-nulle" data-derniere-lecture="jamais">{LECTURE.jamais}</p>;
  return (
    <p className="secondaire marge-nulle" data-derniere-lecture={luLe.toISOString()}>
      {LECTURE.le(dateParis(luLe))}
      {lectureAncienne(luLe, maintenant) && <> <span data-lecture-ancienne><Marqueur famille="etat-attention">{LECTURE.ancienne}</Marqueur></span></>}
    </p>
  );
}

export function PastilleStock({ disponible }: { disponible: number | null }) {
  const p = pastilleStock(disponible);
  if (p === 'rupture') return <span data-pastille="rupture"><Marqueur famille="etat-echec">{STOCKS.rupture}</Marqueur></span>;
  if (p === 'bas') return <span data-pastille="bas"><Marqueur famille="etat-attention">{STOCKS.bas}</Marqueur></span>;
  if (p === 'inconnu') return <span data-pastille="inconnu"><Marqueur famille="etat-ombre">{STOCKS.inconnu}</Marqueur></span>;
  return null;
}

function Lots({ s }: { s: StockLu }) {
  if (s.lots.length === 0) return <span className="vide">{STOCKS.sansLot}</span>;
  return (
    <details className="lg-lots" data-lots={s.lots.length}>
      <summary>{STOCKS.lots(s.lots.length)}</summary>
      <ul className="lg-lots-liste">
        {s.lots.map((l, i) => (
          <li key={`${l.numero ?? ''}-${i}`}>
            <span className="code">{l.numero ?? STOCKS.sansNumero}</span> · {STOCKS.lot.quantite} {nombre(l.quantite)}
            {l.dateLimite !== null && <> · {STOCKS.lot.dateLimite} {l.dateLimite.slice(0, 10).split('-').reverse().join('/')}</>}
          </li>
        ))}
      </ul>
    </details>
  );
}

// Nom du produit et de sa variante au-dessus du code, avec le lien vers sa fiche quand elle existe ; code sans variante : « non relié à la boutique ».
// Un relevé de variantes jamais lu (`produit` absent) n'écrit rien par ligne : la page le dit une fois.
function NomDuProduit({ s }: { s: StockLu }) {
  if (s.produit === undefined) return null;
  if (s.produit === null) return <span className="caption secondaire lg-sous" data-non-relie>{STOCKS.nonRelie}<br /></span>;
  const nom = s.produit.variante === null ? s.produit.titre : `${s.produit.titre} · ${s.produit.variante}`;
  return (
    <span className="lg-sous" data-nom-produit={s.produit.produitId}>
      {s.produit.fiche ? <Link href={adresseFicheProduit(s.produit.produitId)} title={STOCKS.voirFiche} data-lien-fiche>{nom}</Link> : nom}
      <br />
    </span>
  );
}

export function TableauStocks({ lignes }: { lignes: readonly StockLu[] }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable lg-tableau" aria-label={STOCKS.titre}>
        <thead>
          <tr>
            <th scope="col">{STOCKS.colonnes.produit}</th>
            <th scope="col" className="nombre">{STOCKS.colonnes.disponible}</th>
            <th scope="col" className="nombre">{STOCKS.colonnes.reserve}</th>
            <th scope="col">{STOCKS.colonnes.etat}</th>
            <th scope="col">{STOCKS.colonnes.lots}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((s) => (
            <tr key={s.code} data-stock={s.code}>
              <td data-libelle={STOCKS.colonnes.produit}><NomDuProduit s={s} /><span className="code fort">{s.code}</span>{s.codeBarre !== null && <span className="caption secondaire lg-sous"> {s.codeBarre}</span>}</td>
              <td data-libelle={STOCKS.colonnes.disponible} className="nombre" data-disponible={s.disponible ?? ''}>{nombre(s.disponible)}</td>
              <td data-libelle={STOCKS.colonnes.reserve} className="nombre">{nombre(s.reserve)}</td>
              <td data-libelle={STOCKS.colonnes.etat}><PastilleStock disponible={s.disponible} /></td>
              <td data-libelle={STOCKS.colonnes.lots} className="lg-facultatif"><Lots s={s} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export { MarqueurRetour };

export interface RetourAffiche extends RetourEcran { transporteur: string | null; numeroSuivi: string | null; demande: number | null }

const jour = (d: Date): string => dateParis(d).slice(0, 10);

export function TableauRetours({ lignes }: { lignes: readonly RetourAffiche[] }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable lg-tableau" aria-label={COLIS_REVENUS.titre}>
        <thead>
          <tr>
            <th scope="col">{COLIS_REVENUS.colonnes.commande}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.etat}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.annonce}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.revenu}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.transporteur}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.suivi}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.articles}</th>
            <th scope="col">{COLIS_REVENUS.colonnes.demande}</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((r) => {
            const a = articlesDuRetour(r.lignes);
            return (
              <tr key={`${r.commande}|${r.annonceLe.toISOString()}`} data-retour={r.commande}>
                <td data-libelle={COLIS_REVENUS.colonnes.commande}><LienCommande numero={r.commande} className="code" /></td>
                <td data-libelle={COLIS_REVENUS.colonnes.etat}><MarqueurRetour code={r.etatCode} /></td>
                <td data-libelle={COLIS_REVENUS.colonnes.annonce}>{jour(r.annonceLe)}</td>
                <td data-libelle={COLIS_REVENUS.colonnes.revenu}>{r.revenuLe === null ? <span className="vide">{COLIS_REVENUS.pasEncore}</span> : jour(r.revenuLe)}</td>
                <td data-libelle={COLIS_REVENUS.colonnes.transporteur}>{r.transporteur === null ? <span className="vide">{COLIS_REVENUS.transporteurInconnu}</span> : texteSurPourEquipe(r.transporteur, COLIS_REVENUS.transporteurInconnu)}</td>
                <td data-libelle={COLIS_REVENUS.colonnes.suivi}>{r.numeroSuivi === null ? <span className="vide">{COLIS_REVENUS.pasEncore}</span> : <span className="code">{r.numeroSuivi}</span>}</td>
                <td data-libelle={COLIS_REVENUS.colonnes.articles} data-articles={`${a.revenus ?? ''}/${a.abimes ?? ''}`}>{COLIS_REVENUS.articles(a.revenus, a.abimes)}</td>
                <td data-libelle={COLIS_REVENUS.colonnes.demande} className="lg-facultatif">{r.demande === null ? <span className="vide">{COLIS_REVENUS.aucuneDemande}</span> : <Link href={`/dossiers/${r.demande}`}>{COLIS_REVENUS.voirDemande}</Link>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
