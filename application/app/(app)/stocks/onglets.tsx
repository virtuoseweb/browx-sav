// Onglets des pages de stocks : stock à l'entrepôt, couverture et liste « à commander », contrôle du catalogue (2026-12-15).
import Link from 'next/link';

const ONGLETS = [['stock', '/stocks', 'Stock'], ['couverture', '/stocks/couverture', 'Couverture et à commander'], ['catalogue', '/stocks/catalogue', 'Contrôle du catalogue']] as const;

export function OngletsStocks({ actif }: { actif: (typeof ONGLETS)[number][0] }) {
  return (
    <nav className="segmente" aria-label="Pages des stocks" data-stocks-pages>
      {ONGLETS.map(([cle, href, libelle]) => <Link key={cle} href={href} aria-current={cle === actif ? 'page' : undefined}>{libelle}</Link>)}
    </nav>
  );
}
