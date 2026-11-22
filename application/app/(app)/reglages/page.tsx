// Réglages (docs/ux-equipe.md §3.8 ; conception `h12/reglages-h13.md`) : une page pour deux rôles, rendue par rôle côté serveur. Une tête qui dit ce
// qui part sans clic, puis cinq questions (seul, prépare, limites, textes et délais, administration repliée pour Simon). Toutes les lectures passent
// par lecture.ts (aucune ne lève) ; chaque clé a une place dans inventaire.ts ; la vue est pure (vue.tsx) ; chaque geste passe par changer
// (commandes-reglages.ts → changerReglage, store/reglages.ts), qui juge le droit, le sens, la confirmation et le panneau, et journalise.
import { auth } from '../../../auth.ts';
import { roleCourant } from '../../../lib/role.ts';
import { NAVIGATION } from '../../../lib/vocabulaire-equipe.ts';
import { changer, changerPhrases, lancer } from './commandes-reglages.ts';
import { lireReglagesPage } from './lecture.ts';
import type { Retour } from './sections.tsx';
import { VueReglages } from './vue.tsx';
import './reglages.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${NAVIGATION.reglages} · SAV Brow.X` };

export default async function Reglages({ searchParams }: { searchParams: Promise<Retour> }) {
  const [session, lu, q] = await Promise.all([auth(), roleCourant(), searchParams]);
  const role = lu === 'admin' ? 'admin' : 'equipe';
  const l = await lireReglagesPage(session?.user?.email ?? '', role);
  return <VueReglages l={l} role={role} q={q} changer={changer} changerPhrases={changerPhrases} lancer={lancer} />;
}
