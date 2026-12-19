// « Contrôle du catalogue » : cinq contrôles de cohérence entre la boutique (variantes_shopify) et l'entrepôt (stocks_futurlog), lus en base seulement
// (jamais Shopify ni Futurlog à l'ouverture). Lecture seule. Prix nuls et fiches abîmées : pas relevés en base, la page le dit sans rien inventer.
import { EnTete, EtatVide, Section } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { controlerCatalogue, controlerFiches } from '../../../../lib/controle-catalogue.ts';
import type { LigneControle } from '../../../../lib/controle-catalogue.ts';
import { DerniereLecture } from '../../../../components/logistique-vues.tsx';
import { fichesGardees, stocksGardes, variantesGardees } from '../../../../../store/logistique.ts';
import { variantesAvecId } from '../../../../../store/couverture.ts';
import '../logistique.css';
import { OngletsStocks } from '../onglets.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contrôle du catalogue · SAV Brow.X' };

const AFFICHEES = 50;

function Tableau({ lignes, nom }: { lignes: readonly LigneControle[]; nom: string }) {
  if (lignes.length === 0) return <EtatVide variante="ligne">Rien à signaler.</EtatVide>;
  return (
    <>
      <div className="tableau-cadre">
        <table className="empilable lg-tableau" aria-label={nom}>
          <thead>
            <tr><th scope="col">Produit</th><th scope="col">Variante</th><th scope="col">Code</th><th scope="col">Ce qui ne va pas</th></tr>
          </thead>
          <tbody>
            {lignes.slice(0, AFFICHEES).map((l, i) => (
              <tr key={`${l.sku}-${i}`}>
                <td data-libelle="Produit">{l.produit}</td>
                <td data-libelle="Variante">{l.variante}</td>
                <td data-libelle="Code"><span className="code">{l.sku}</span></td>
                <td data-libelle="Ce qui ne va pas">{l.probleme}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {lignes.length > AFFICHEES && <p className="caption secondaire marge-nulle">{AFFICHEES} premières lignes sur {lignes.length} : le tableau téléchargé les contient toutes.</p>}
    </>
  );
}

export default async function PageControleCatalogue() {
  const maintenant = new Date();
  const [stocks, variantes] = await Promise.all([stocksGardes(base().db).catch(() => null), variantesGardees(base().db).catch(() => null)]);
  if (stocks === null || variantes === null) {
    return (
      <>
        <EnTete titre="Contrôle du catalogue" /><OngletsStocks actif="catalogue" />
        <EtatVide>Les données ne se lisent pas pour l’instant. Réessayez dans un moment.</EtatVide>
      </>
    );
  }
  if (stocks.lignes.length === 0 || variantes.lignes.length === 0) {
    return (
      <>
        <EnTete titre="Contrôle du catalogue" /><OngletsStocks actif="catalogue" />
        <EtatVide>Pas encore de données : la boutique ou l’entrepôt n’a pas encore été lu.</EtatVide>
      </>
    );
  }
  const r = controlerCatalogue(
    variantes.lignes.map((v) => ({ sku: v.sku, produitId: v.produitId, titreProduit: v.titreProduit, titreVariante: v.titreVariante, statut: v.statut })),
    stocks.lignes.map((s) => ({ code: s.code, codeBarre: s.codeBarre, disponible: s.disponible })),
  );
  const [avecId, fiches] = await Promise.all([variantesAvecId(base().db).catch(() => null), fichesGardees(base().db).catch(() => null)]);
  const f = avecId !== null && fiches !== null ? controlerFiches(avecId, fiches.fiches) : null;
  const luLe = stocks.luLe !== null && variantes.luLe !== null ? (stocks.luLe < variantes.luLe ? stocks.luLe : variantes.luLe) : null;
  const sections: { id: string; titre: string; lignes: LigneControle[] }[] = [
    { id: 'cc-sans-ean', titre: 'Sans code-barres valide', lignes: r.sansEan },
    { id: 'cc-doublons', titre: 'Doublons', lignes: r.doublons },
    { id: 'cc-sans-stock', titre: 'Actifs sans stock', lignes: r.sansStock },
    { id: 'cc-entrepot-seul', titre: 'À l’entrepôt, pas dans la boutique', lignes: r.entrepotSeul },
    { id: 'cc-boutique-seule', titre: 'Dans la boutique, pas à l’entrepôt', lignes: r.boutiqueSeule },
    ...(f === null ? [] : [{ id: 'cc-prix-nul', titre: 'Prix nul', lignes: f.prixNul }, { id: 'cc-fiche-abimee', titre: 'Fiche abîmée', lignes: f.ficheAbimee }]),
  ];
  return (
    <>
      <EnTete titre="Contrôle du catalogue" phrase="Ce qui ne colle pas entre la boutique et l’entrepôt, d’après la dernière lecture." actions={<a className="bouton bouton-secondaire" href="/stocks/catalogue/export" data-export-csv>Télécharger le tableau</a>} /><OngletsStocks actif="catalogue" />
      <div className="lg-resume">
        <DerniereLecture luLe={luLe} maintenant={maintenant} />
        <p className="secondaire marge-nulle" data-resume-controle>{sections.map((s) => `${s.lignes.length} ${s.titre.toLowerCase()}`).join(' · ')}</p>
      </div>
      {sections.map((s) => (
        <Section key={s.id} id={s.id} titre={`${s.titre} (${s.lignes.length})`}>
          <Tableau lignes={s.lignes} nom={s.titre} />
        </Section>
      ))}
      {f === null && (
        <Section id="cc-prix" titre="Prix et fiches">
          <p className="secondaire marge-nulle">Relevés au prochain passage.</p>
        </Section>
      )}
    </>
  );
}
