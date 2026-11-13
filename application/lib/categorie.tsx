// Petit marqueur de catégorie d'un e-mail (lot L16, store/categories.ts) : la File l'affiche sur chaque ligne, le dossier sur chaque décision.
// `categorie` : la colonne `categorie` des lectures de store/tableau.ts (categorieEnBase), ou categorieDe(...) sur une décision déjà lue.
import { LIBELLE_CLIENT, categorieAffichee } from './libelles.ts';

export function MarqueurCategorie({ categorie }: { categorie: string }) {
  const s = categorieAffichee(categorie);
  // Même rendu que Marqueur (lib/affichage.tsx), sans l'importer : affichage.tsx importe ce module.
  return <span className={`marqueur ${s.famille}`} title={`Catégorie : ${s.libelle}`} data-categorie={categorie}><span className="pastille" aria-hidden="true" />{s.libelle}</span>;
}

// Client connu (commandes trouvées), sans commande, ou non vérifié (null) : une légende discrète, jamais l'adresse.
export function MentionClient({ connu }: { connu: boolean | null }) {
  const cle = connu === null ? 'inconnu' : connu ? 'connu' : 'nouveau';
  return <span className="caption secondaire" data-client={cle}>{LIBELLE_CLIENT[cle]}</span>;
}
