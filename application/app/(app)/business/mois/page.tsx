// Mes chiffres > Par mois : les 13 derniers mois civils (heure de Paris), un mois par ligne, avec le rapport de TVA en Excel et l'export CSV. Composant serveur,
// base seulement (jamais Shopify à l'ouverture). Une valeur inconnue s'affiche « — », jamais 0 ; la marge suit la règle de couverture des ventes.
import Link from 'next/link';
import 'server-only';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { chargerMois } from '../../../../lib/chiffres-mois-donnees.ts';
import type { EtatMois, LigneMois } from '../../../../lib/chiffres-mois.ts';
import { MOIS, TEXTES, euros, nombre, pourcent } from '../../../../lib/chiffres-textes.ts';
import { CHIFFRES_EQUIPE as M } from '../../../../lib/vocabulaire-equipe.ts';
import { BandeauFraicheur } from '../bandeau-fraicheur.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Par mois · Mes chiffres · SAV Brow.X' };

const ETAT: Record<EtatMois, string | null> = { complet: null, en_cours: 'en cours', incomplet: 'incomplet', absent: 'aucun chiffre' };
const nomMois = (m: string): string => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const tiret = (v: string | null): string => v ?? '—';

function Ligne({ l }: { l: LigneMois }) {
  const d = l.devise ?? 'EUR';
  const e = (c: number | null) => tiret(l.etat === 'absent' ? null : euros(c, d));
  return (
    <tr data-mois={l.mois} data-etat={l.etat}>
      <th scope="row">{nomMois(l.mois)}{ETAT[l.etat] && <> <span className="secondaire">({ETAT[l.etat]})</span></>}</th>
      <td className="nombre">{tiret(nombre(l.commandes))}</td>
      <td className="nombre" data-centimes={l.ventesCentimes ?? undefined}>{e(l.ventesCentimes)}</td>
      <td className="nombre" data-centimes={l.taxeCentimes ?? undefined}>{e(l.taxeCentimes)}</td>
      <td className="nombre">{e(l.rembourseCentimes)}</td>
      <td className="nombre">{e(l.coutCentimes)}</td>
      <td className="nombre" data-centimes={l.margeCentimes ?? undefined}>{e(l.margeCentimes)}</td>
      <td className="nombre">{tiret(pourcent(l.tauxMarge, 1))}</td>
      <td>{l.etat === 'absent' ? <span className="secondaire">—</span> : <Link href={`/business/mois/tva?mois=${l.mois}`} prefetch={false} data-rapport-tva={l.mois}>Rapport TVA (Excel)</Link>}</td>
    </tr>
  );
}

export default async function ParMois() {
  let b;
  try {
    b = await chargerMois(base().db, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] base : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Par mois" courant="Par mois" ariane={[{ href: '/business', libelle: M.titre }]} /><EtatVide>{TEXTES.sourceIllisible}</EtatVide></>);
  }
  if (b.etat === 'vide') {
    return (<><EnTeteEquipe titre="Par mois" courant="Par mois" ariane={[{ href: '/business', libelle: M.titre }]} /><BandeauFraicheur couverture={b.couverture} dernierJour={null} /><EtatVide>Aucun chiffre enregistré pour le moment.</EtatVide></>);
  }
  return (
    <>
      <EnTeteEquipe titre="Par mois" courant="Par mois" ariane={[{ href: '/business', libelle: M.titre }]}
        actions={<Link href="/business/mois/export" className="bouton bouton-secondaire" data-export prefetch={false}>Télécharger en CSV</Link>} />
      <BandeauFraicheur couverture={b.couverture} dernierJour={b.dernierJour} />
      <Section titre="Les 13 derniers mois" id="titre-mois">
        <div className="tableau-cadre" tabIndex={0} role="region" aria-label="Chiffres mois par mois">
          <table data-tableau-mois>
            <thead>
              <tr>
                <th scope="col">Mois</th><th scope="col" className="nombre">Commandes</th><th scope="col" className="nombre">Ventes TTC</th><th scope="col" className="nombre">TVA</th>
                <th scope="col" className="nombre">Remboursements</th><th scope="col" className="nombre">Coût d&apos;achat</th><th scope="col" className="nombre">Marge</th><th scope="col" className="nombre">Taux de marge</th>
                <th scope="col"><span className="graph-sr">Rapport</span></th>
              </tr>
            </thead>
            <tbody>{b.lignes.map((l) => <Ligne key={l.mois} l={l} />)}</tbody>
          </table>
        </div>
        <p className="secondaire marge-nulle">« — » : chiffre non lu. La marge n&apos;est affichée que si le coût d&apos;achat est connu pour presque toutes les ventes. Les remboursements sont comptés au mois de la commande.</p>
      </Section>
    </>
  );
}
