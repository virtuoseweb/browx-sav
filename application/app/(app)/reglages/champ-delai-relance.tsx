// REGLAGES-DELAIS-ECRAN (lot 3) : délai avant la relance unique de la cliente (réglage relance_delai_jours_ouvres, store/conversations.ts lireDelais),
// rendu dans la vue de l'équipe. Il affiche la valeur en vigueur et la propose dans le champ ; « par défaut » dès que la valeur en base n'est pas
// celle appliquée (absente, ou invalide : store/reglages.ts valeurEffective rend alors le défaut du registre, jamais une valeur supposée réglée).
// Le geste passe par la Server Action `changer` reçue en paramètre : les bornes et le droit (toute l'équipe) sont jugés par le magasin
// (store/reglages.ts), jamais ici. Composants et classes existants (docs/design.md), aucune nouveauté visuelle.
import { Marqueur } from '../../../lib/affichage.tsx';
import { REGLAGES_EQUIPE } from '../../../lib/vocabulaire-equipe.ts';
import { CLE_DELAI_RELANCE } from '../../../../store/reglages.ts';
import type { ReglageAffiche } from '../../../../store/reglages.ts';

export function ChampDelaiRelance({ r, action }: { r: ReglageAffiche; action: (f: FormData) => void | Promise<void> }) {
  return (
    <>
      <p className="marge-nulle secondaire">{REGLAGES_EQUIPE.relancePhrase}</p>
      {r.effective === null
        ? <Marqueur famille="etat-echec">{REGLAGES_EQUIPE.relanceIllisible}</Marqueur>
        : <Marqueur famille="etat-ombre">{REGLAGES_EQUIPE.relanceJours(Number(r.effective))}{r.brute !== r.effective ? ` ${REGLAGES_EQUIPE.parDefaut}` : ''}</Marqueur>}
      <form action={action} className="rg-form" data-cle={CLE_DELAI_RELANCE}>
        <input type="hidden" name="cle" value={CLE_DELAI_RELANCE} />
        <label className="rg-champ">
          <span className="caption-mono secondaire">{REGLAGES_EQUIPE.relanceChamp}</span>
          <input className="champ" type="number" name="valeur" inputMode="numeric" min={1} max={30} required defaultValue={r.effective ?? undefined} />
        </label>
        <label className="rg-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>{REGLAGES_EQUIPE.relanceConfirmer}</span>
        </label>
        <button type="submit" className="bouton bouton-secondaire">{REGLAGES_EQUIPE.relanceBouton}</button>
      </form>
    </>
  );
}
