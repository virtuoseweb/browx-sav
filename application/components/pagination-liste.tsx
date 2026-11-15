// Pagination des listes de clientes : « Page X sur Y », Première / Précédente / Suivante / Dernière (désactivés quand sans objet), choix du
// nombre par page. Tout passe par l'adresse (hrefListe) : aucun script, aucune donnée de cliente. Boutons de 44 px au téléphone (listes.css).
import Link from 'next/link';
import { hrefListe, premierePage } from '../lib/business.ts';
import type { EtatListe } from '../lib/business.ts';
import { boutonsPages, taillesPermises } from '../lib/pages-liste.ts';
import { LISTES, pageSur, taillePage } from '../lib/vocabulaire-listes.ts';

function Bouton({ actif, href, children }: { actif: boolean; href: string; children: string }) {
  if (!actif) return <button type="button" className="bouton bouton-secondaire" disabled>{children}</button>;
  return <Link className="bouton bouton-secondaire" href={href}>{children}</Link>;
}

export function ChoixTaille({ etat }: { etat: EtatListe }) {
  return (
    <nav className="taille-page" aria-label={LISTES.parPage}>
      <span className="secondaire">{LISTES.parPage}</span>
      {taillesPermises().map((t) => (
        <Link key={t} href={hrefListe({ ...premierePage(etat), taille: t })} className="taille-lien" data-taille={t} aria-current={etat.taille === t ? 'true' : undefined} title={taillePage(t)}>{t}</Link>
      ))}
    </nav>
  );
}

// `lue` : la page réellement lue (pages et suivant viennent de la lecture : le total bouge).
export function Pagination({ etat, lue, libelle }: { etat: EtatListe; lue: { page: number; pages: number; suivant: string | null; sautImpossible: boolean; precedentePossible: boolean }; libelle: string }) {
  const b = boutonsPages(lue.page, lue.pages);
  const vers = (page: number, apres: string | null = null): string => hrefListe({ ...etat, page, apres });
  return (
    <div className="pagination-liste" data-pages={lue.pages} data-page={lue.page}>
      <p className="pagination-etat marge-nulle" aria-live="polite" data-page-sur>{pageSur(lue.page, lue.pages)}</p>
      {lue.page > 1 && !lue.precedentePossible && <p className="secondaire marge-nulle" data-precedente-impossible>{LISTES.precedenteImpossible}</p>}
      {lue.sautImpossible && <p className="secondaire marge-nulle" data-saut-impossible>{LISTES.sautImpossible}</p>}
      <nav className="pagination" aria-label={libelle}>
        <Bouton actif={b.premiere} href={vers(1)}>{LISTES.premiere}</Bouton>
        <Bouton actif={b.precedente && lue.precedentePossible} href={vers(lue.page - 1)}>{LISTES.precedente}</Bouton>
        <Bouton actif={b.suivante} href={vers(lue.page + 1, lue.suivant)}>{LISTES.suivante}</Bouton>
        <Bouton actif={b.derniere} href={vers(lue.pages)}>{LISTES.derniere}</Bouton>
      </nav>
      <ChoixTaille etat={etat} />
    </div>
  );
}
