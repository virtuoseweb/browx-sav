// Champ « conversations rejouées par passage » de la mesure d'ombre (réglage ombre_fils_par_passage, store/ombre-fils.ts), rendu dans les détails
// techniques réservés à l'administration. Il affiche toujours la valeur en vigueur (la valeur de départ y compris, marquée « par défaut ») et la
// propose dans le champ. Le geste passe par la Server Action `changer` (commandes-reglages.ts), reçue en paramètre : le droit et les bornes sont jugés
// par le magasin (store/reglages.ts), jamais ici. Composants et classes existants (docs/design.md), aucune nouveauté visuelle.
import { Marqueur } from '../../../lib/affichage.tsx';
import { LIBELLE_OMBRE_FILS } from '../../../lib/journal-reglages.ts';
import { CLE_FILS_REJOUES, OMBRE_FILS_DEPART, OMBRE_FILS_MAX, OMBRE_FILS_MIN, SIMULATIONS_PAR_FIL } from '../../../../store/ombre-fils.ts';
import type { ReglageAffiche } from '../../../../store/reglages.ts';

export function ChampOmbreFils({ r, action }: { r: ReglageAffiche; action: (f: FormData) => void | Promise<void> }) {
  return (
    <div className="carte" data-reglage={CLE_FILS_REJOUES}>
      <h3 className="display-sm" title={CLE_FILS_REJOUES}>{LIBELLE_OMBRE_FILS}</h3>
      {r.effective === null
        ? <Marqueur famille="etat-echec">illisible en base : la mesure d&apos;ombre s&apos;arrête tant que ce nombre n&apos;est pas corrigé</Marqueur>
        : <Marqueur famille="etat-ombre">{r.effective} conversation{r.effective === '1' ? '' : 's'}{r.brute === null ? ' (par défaut)' : ''}</Marqueur>}
      <form action={action} className="rg-form" data-cle={CLE_FILS_REJOUES}>
        <input type="hidden" name="cle" value={CLE_FILS_REJOUES} />
        <label className="rg-champ">
          <span className="caption-mono secondaire">Nombre de conversations par passage ({OMBRE_FILS_MIN} à {OMBRE_FILS_MAX})</span>
          <input className="champ" type="number" name="valeur" inputMode="numeric" min={OMBRE_FILS_MIN} max={OMBRE_FILS_MAX} required defaultValue={r.effective ?? undefined} />
        </label>
        <label className="rg-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>Je confirme : la mesure d&apos;ombre rejoue ce nombre de conversations à chaque passage (chaque conversation coûte environ {SIMULATIONS_PAR_FIL} appels d&apos;IA)</span>
        </label>
        <button type="submit" className="bouton bouton-secondaire">Changer le nombre</button>
      </form>
      <p className="secondaire marge-nulle">
        Valeur habituelle : {OMBRE_FILS_DEPART}. Après un changement de règles, la monter (jusqu&apos;à {OMBRE_FILS_MAX}) pour tout rejouer, puis la remettre à {OMBRE_FILS_DEPART}.
        Chaque conversation coûte environ {SIMULATIONS_PAR_FIL} appels d&apos;IA. Réservé aux adresses d&apos;administration.
      </p>
    </div>
  );
}
