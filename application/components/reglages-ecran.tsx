// Panneau « Réglages » d'un écran (Simon, 2026-12-15 : « Réglages dans chaque écran, avec moins de texte ») : un bouton qui déplie SEULEMENT les réglages
// de cet écran (app/(app)/reglages/inventaire.ts REGLAGES_PAR_ECRAN, seule source de l'association). Mêmes rangées (RangeeDe), mêmes droits et même
// magasin que /reglages ; seul le retour d'un geste change (changerDepuis : l'écran d'où il part). Un rôle sans droit de modifier voit la valeur.
// Écran sans réglage, ou aucun visible pour ce rôle : rien (pas de bouton vide).
import { auth } from '../auth.ts';
import { ACTIONS_CARTES, CLE_ACTION, carteAction } from '../lib/actions-reglages.ts';
import { roleCourant } from '../lib/role.ts';
import { APPRENDRE_HISTORIQUE, REGLAGES_ECRAN } from '../lib/vocabulaire-reglages-ecran.ts';
import { base } from '../lib/base.ts';
import { dateParis } from '../lib/affichage.tsx';
import { and, desc, sql } from 'drizzle-orm';
import { passages } from '../../store/schema.ts';
import { apprendreDeLHistorique } from '../app/(app)/reglages/commandes-historique.ts';
import { changerDepuis, changerPhrases } from '../app/(app)/reglages/commandes-reglages.ts';
import { entreesDeEcran, entreesVisibles } from '../app/(app)/reglages/inventaire.ts';
import type { EcranReglage } from '../app/(app)/reglages/inventaire.ts';
import { lireReglagesEcran } from '../app/(app)/reglages/lecture.ts';
import { RangeeDe } from '../app/(app)/reglages/rangees.tsx';
import type { Contexte, Retour } from '../app/(app)/reglages/rangees.tsx';
import '../app/(app)/reglages/reglages.css';

const un = (q: Retour, k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);
const ICONE = <svg className="rg-ecran-icone" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden="true"><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" /><circle cx="10.5" cy="4.5" r="1.5" /><circle cx="5.5" cy="11.5" r="1.5" /></svg>;

// Dernier rejeu en ombre (une ligne `passages` portant le marqueur ombre_humain) : quand, et combien de conversations lues (`cibles`).
async function dernierRejeu(): Promise<{ quand: Date; lues: number; reussi: boolean; enCours: boolean } | null | 'illisible'> {
  try {
    const { db } = base();
    const [l] = await db.select({ debut: passages.debut, fin: passages.fin, statut: passages.statut, comptes: passages.comptes }).from(passages)
      .where(and(sql`${passages.comptes} ->> 'ombre_humain' is not null`, sql`${passages.statut} <> 'en_cours'`)).orderBy(desc(passages.debut)).limit(1);
    const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(passages).where(sql`${passages.statut} = 'en_cours' and ${passages.comptes} ->> 'ombre_humain' is not null`);
    if (l === undefined) return null;
    return { quand: l.fin ?? l.debut, lues: Number(l.comptes?.cibles ?? 0), reussi: l.statut === 'reussi', enCours: (c?.n ?? 0) > 0 };
  } catch {
    return 'illisible';
  }
}

const ISSUES_OK = new Set(['accepte']);
export function PhraseHistorique({ q }: { q: Retour }) {
  const h = un(q, 'historique');
  if (h === null) return null;
  const t = ISSUES_OK.has(h) ? APPRENDRE_HISTORIQUE.accepte : h === 'ambigu' ? APPRENDRE_HISTORIQUE.ambigu : h === 'jeton_absent' ? APPRENDRE_HISTORIQUE.jeton : APPRENDRE_HISTORIQUE.refus;
  return <p className="marge-nulle rg-usage" data-historique={h} role="status">{t}</p>;
}

async function ApprendreHistorique({ q }: { q: Retour }) {
  // L'interrupteur de l'ombre n'est lu que par ses quatre modules (jobs/ombre-isolement.test.ts) : son état se voit dans Réglages.
  const dernier = await dernierRejeu();
  const phraseDernier = dernier === null ? APPRENDRE_HISTORIQUE.jamais : dernier === 'illisible' ? REGLAGES_ECRAN.illisible
    : dernier.reussi ? APPRENDRE_HISTORIQUE.dernier(dateParis(dernier.quand), dernier.lues) : APPRENDRE_HISTORIQUE.derniereEchec(dateParis(dernier.quand));
  return (
    <div className="rg-ecran-historique" data-apprendre-historique>
      <p className="marge-nulle secondaire">{APPRENDRE_HISTORIQUE.phrase}</p>
      <p className="marge-nulle rg-usage">{phraseDernier}{dernier !== null && dernier !== 'illisible' && dernier.enCours ? ` ${APPRENDRE_HISTORIQUE.enCours}` : ''}</p>
      <PhraseHistorique q={q} />
      <details className="rg-geste">
        <summary className="bouton bouton-secondaire"><span className="rg-geste-ferme">{APPRENDRE_HISTORIQUE.bouton}</span><span className="rg-geste-ouvert">{APPRENDRE_HISTORIQUE.annuler}</span></summary>
        <form action={apprendreDeLHistorique} className="rg-confirmation">
          <input type="hidden" name="confirme" value="oui" />
          <p className="marge-nulle">{APPRENDRE_HISTORIQUE.phrase}</p>
          <button type="submit" className="bouton bouton-secondaire">{APPRENDRE_HISTORIQUE.confirmer}</button>
        </form>
      </details>
    </div>
  );
}

export async function ReglagesEcran({ ecran, q = {} }: { ecran: EcranReglage; q?: Retour }) {
  const [session, lu] = await Promise.all([auth(), roleCourant()]);
  const role = lu === 'admin' ? 'admin' : 'equipe';
  const historique = ecran === 'reponses_types' && role === 'admin';
  if (entreesDeEcran(ecran).length === 0 && !historique) return null;
  const l = await lireReglagesEcran(session?.user?.email ?? '', ecran);
  const action = changerDepuis.bind(null, ecran);
  const faits = l.faits ?? { aujourdhui: {}, versionApi: null, compteIllisible: true };
  const r = l.r;
  const cartes = new Map(r === null ? [] : ACTIONS_CARTES.map((a) => [CLE_ACTION[a], carteAction(a, r, faits)] as const));
  const c: Contexte | null = r === null ? null : { r, q, role, action, phrases: changerPhrases, etat: l.etat, cartes, usage: l.usage, depenseMois: l.depenseMois };
  const entrees = c === null ? [] : entreesVisibles(ecran, role, c.cartes);
  if (entrees.length === 0 && !historique) return null;
  // Le panneau s'ouvre de lui-même quand le retour d'un geste (fait, inchangé, refusé) ou du lancement le concerne.
  const retourIci = c !== null && entrees.some((e) => [un(q, 'fait'), un(q, 'inchange'), un(q, 'refus') !== null ? un(q, 'a') : null].includes(e.ancre));
  const ouvert = retourIci || (historique && un(q, 'historique') !== null);
  return (
    <details className="rg-ecran" data-reglages-ecran={ecran} open={ouvert}>
      <summary className="bouton bouton-secondaire rg-ecran-bouton">{ICONE}<span>{REGLAGES_ECRAN.bouton}</span></summary>
      <div className="rg-ecran-corps">
        {c === null ? <p className="marge-nulle secondaire">{REGLAGES_ECRAN.illisible}</p> : (
          <ul className="carte rg-liste" aria-label={REGLAGES_ECRAN.titre}>
            {entrees.map((e) => <RangeeDe key={e.ancre} e={e} c={c} />)}
          </ul>
        )}
        {historique && <ApprendreHistorique q={q} />}
      </div>
    </details>
  );
}
