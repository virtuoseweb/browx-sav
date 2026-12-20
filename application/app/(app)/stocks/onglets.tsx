// Onglets des pages de stocks : stock à l'entrepôt, couverture et liste « à commander », contrôle du catalogue (2026-12-15). Chaque libellé est le titre de sa page ; onglets soulignés comme Clientes (2026-12-19).
import Link from 'next/link';

const ONGLETS = [['stock', '/stocks', 'Stocks'], ['couverture', '/stocks/couverture', 'Couverture'], ['catalogue', '/stocks/catalogue', 'Contrôle du catalogue']] as const;

export function OngletsStocks({ actif }: { actif: (typeof ONGLETS)[number][0] }) {
  return (
    <nav className="onglets onglets-soulignes" aria-label="Pages des stocks" data-stocks-pages>
      {ONGLETS.map(([cle, href, libelle]) => <Link key={cle} href={href} className="onglet" aria-current={cle === actif ? 'page' : undefined}>{libelle}</Link>)}
    </nav>
  );
}
