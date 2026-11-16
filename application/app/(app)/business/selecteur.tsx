// Sélecteur de période de Mes chiffres (§K.1) : composant serveur, liens et formulaires GET, AUCUN script. L'état vit dans l'URL (enParametres) : chaque
// lien le porte, il se partage et passe d'une page à l'autre. Un formulaire pose ses propres clés et reprend le reste en champs cachés (jamais une clé
// répétée). Sous le sélecteur : la phrase « comparé à quoi », toujours, et le message d'un choix non reconnu.
import Link from 'next/link';
import { BORNE_PREMIER_JOUR } from '../../../lib/chiffres-periodes.ts';
import type { Choix, CodeChoix, PeriodeResolue, TypePeriode } from '../../../lib/chiffres-periodes.ts';
import { champsCaches, hrefChiffres } from '../../../lib/chiffres-donnees.ts';
import { libellePeriode, messageChoix, phraseComparaison } from '../../../lib/chiffres-textes.ts';

const CHOIX_PERIODES: readonly [TypePeriode, string][] = [
  ['7j', '7 jours'], ['30j', '30 jours'], ['semaine', 'Semaine'], ['mois', 'Mois'], ['trimestre', 'Trimestre'], ['semestre', 'Semestre'], ['annee', 'Année'], ['12mois', '12 mois glissants'],
];
const CIVILES: readonly [TypePeriode, string][] = [['semaine', 'la semaine'], ['mois', 'le mois'], ['trimestre', 'le trimestre'], ['semestre', 'le semestre'], ['annee', 'l\'année']];

// `extra` : paramètres propres à la page (par exemple `lancements` sur Ventes), portés par chaque lien et chaque formulaire du sélecteur (§K.1).
export function Selecteur({ chemin, choix, periode, erreurs, repetees = [], dernierJour, extra = {} }: { chemin: string; choix: Choix; periode: PeriodeResolue; erreurs: readonly CodeChoix[]; repetees?: readonly string[]; dernierJour: string; extra?: Record<string, string> }) {
  const lien = (x: Partial<Choix>) => hrefChiffres(chemin, { ...choix, ...x }, extra);
  const caches = (sauf: readonly string[]) => [...champsCaches(choix, sauf), ...Object.entries(extra)].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const nav = periode.navigation;
  const message = messageChoix(erreurs, repetees);
  const bornes = { min: BORNE_PREMIER_JOUR, max: dernierJour };
  const civileCourante = CIVILES.some(([t]) => t === choix.periode) ? choix.periode : 'semaine';
  return (
    <section className="cf-selecteur carte" aria-label="Période affichée" data-selecteur>
      <div className="cf-selecteur-ligne">
        <span className="cf-selecteur-titre">{libellePeriode(periode)}</span>
        <nav className="cf-navigation" aria-label="Changer de période">
          {nav.precedente ? <Link className="bouton bouton-secondaire" href={lien(nav.precedente)} data-nav="precedente">← Période d&apos;avant</Link> : null}
          {nav.suivante ? <Link className="bouton bouton-secondaire" href={lien(nav.suivante)} data-nav="suivante">Période suivante →</Link> : null}
        </nav>
      </div>
      <div className="segmente cf-choix" role="group" aria-label="Période">
        {CHOIX_PERIODES.map(([t, l]) => (
          <Link key={t} href={lien({ periode: t, ancre: null, du: null, au: null })} aria-current={choix.periode === t ? 'page' : undefined} data-periode={t}>{l}</Link>
        ))}
        <a href="#cf-perso" aria-current={choix.periode === 'perso' ? 'page' : undefined} data-periode="perso">Personnalisée</a>
      </div>
      <div className="cf-formulaires">
        <form method="get" action={chemin} className="cf-form" id="cf-perso" aria-label="Période personnalisée">
          {caches(['periode', 'ancre', 'du', 'au'])}
          <input type="hidden" name="periode" value="perso" />
          <label className="cf-champ">Du <input type="date" name="du" required defaultValue={choix.du ?? periode.courante.de} {...bornes} /></label>
          <label className="cf-champ">au <input type="date" name="au" required defaultValue={choix.au ?? periode.courante.a} {...bornes} /></label>
          <button type="submit" className="bouton bouton-secondaire">Afficher</button>
        </form>
        <form method="get" action={chemin} className="cf-form" aria-label="Période précise">
          {caches(['periode', 'ancre', 'du', 'au'])}
          <label className="cf-champ">Voir
            <select name="periode" defaultValue={civileCourante}>{CIVILES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select>
          </label>
          <label className="cf-champ">du <input type="date" name="ancre" required defaultValue={choix.ancre ?? periode.courante.a} {...bornes} /></label>
          <button type="submit" className="bouton bouton-secondaire">Afficher</button>
        </form>
      </div>
      <div className="cf-selecteur-ligne">
        <span className="cf-sous-titre">Comparer à</span>
        <div className="segmente" role="group" aria-label="Comparer à">
          <Link href={lien({ contre: 'avant', cdu: null, cau: null })} aria-current={choix.contre === 'avant' ? 'page' : undefined} data-contre="avant">Période d&apos;avant</Link>
          <Link href={lien({ contre: 'an-dernier', cdu: null, cau: null })} aria-current={choix.contre === 'an-dernier' ? 'page' : undefined} data-contre="an-dernier">Même période l&apos;an dernier</Link>
          <a href="#cf-autre" aria-current={choix.contre === 'perso' ? 'page' : undefined} data-contre="perso">Autre période</a>
        </div>
        <form method="get" action={chemin} className="cf-form" id="cf-autre" aria-label="Autre période de comparaison">
          {caches(['contre', 'cdu', 'cau'])}
          <input type="hidden" name="contre" value="perso" />
          <label className="cf-champ">Du <input type="date" name="cdu" required defaultValue={choix.cdu ?? periode.reference.plage.de} {...bornes} /></label>
          <label className="cf-champ">au <input type="date" name="cau" required defaultValue={choix.cau ?? periode.reference.plage.a} {...bornes} /></label>
          <button type="submit" className="bouton bouton-secondaire">Comparer</button>
        </form>
      </div>
      <p className="cf-comparaison marge-nulle" data-comparaison>{phraseComparaison(periode)}</p>
      {message && <p className="cf-message marge-nulle" role="status" data-choix-refuse>{message}</p>}
    </section>
  );
}
