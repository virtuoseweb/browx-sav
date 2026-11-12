'use client';
// Menu latéral (docs/design.md §7) : ligne active en encre avec l'indicateur de 2 px, inactive en `body`.
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export const SECTIONS = [
  { href: '/', libelle: 'Tableau de bord' },
  { href: '/file', libelle: 'File' },
  { href: '/exceptions', libelle: 'Exceptions' },
  { href: '/dossiers', libelle: 'Dossiers' },
  { href: '/clients', libelle: 'Clients' },
  { href: '/passages', libelle: 'Passages' },
  { href: '/alertes', libelle: 'Alertes' },
  { href: '/reglages', libelle: 'Réglages' },
  { href: '/canvas', libelle: 'Canvas' },
  { href: '/modeles', libelle: 'Modèles' },
] as const;

export function Navigation() {
  const chemin = usePathname();
  return (
    <nav className="menu" aria-label="Sections">
      <ul>
        {SECTIONS.map((s) => {
          const actif = s.href === '/' ? chemin === '/' : chemin === s.href || chemin.startsWith(`${s.href}/`);
          return (
            <li key={s.href}>
              <Link href={s.href} aria-current={actif ? 'page' : undefined}>{s.libelle}</Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
