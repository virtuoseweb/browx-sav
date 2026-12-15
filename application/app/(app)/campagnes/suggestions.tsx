// Suggestions de la page « Nouvelle campagne » : demandes ouvertes qui attendent la même chose (lib/campagnes.ts, suggestions). Chaque ligne est un
// lien qui pré-remplit les critères du formulaire ; rien n'est créé ici, tous les contrôles de la création restent (plafond, nombre confirmé,
// case, rôle). Sans état ni lecture : rendu testable.
import Link from 'next/link';
import { lienDeSuggestion } from '../../../lib/campagnes.ts';
import type { Suggestion } from '../../../lib/campagnes.ts';
import { Section } from '../../../lib/affichage.tsx';
import { SUGGESTIONS_TEXTES, phraseDeSuggestion } from '../../../lib/vocabulaire-campagnes.ts';

export function Suggestions({ suggestions }: { suggestions: Suggestion[] }) {
  if (suggestions.length === 0) return null;
  return (
    <Section titre={SUGGESTIONS_TEXTES.titre} id="titre-suggestions">
      <p className="secondaire marge-nulle">{SUGGESTIONS_TEXTES.intro}</p>
      <ul className="liste-nue" data-suggestions>
        {suggestions.map((s) => {
          const p = phraseDeSuggestion(s.criteres.flux ?? '', s.criteres.motif ?? '', s.cibles);
          return (
            <li key={lienDeSuggestion(s.criteres)} data-suggestion={s.cibles}>
              <span className="fort">{p.titre}</span><span className="secondaire"> : {p.detail}</span>{' '}
              <Link href={lienDeSuggestion(s.criteres)} className="bouton bouton-secondaire">{SUGGESTIONS_TEXTES.lien}</Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
