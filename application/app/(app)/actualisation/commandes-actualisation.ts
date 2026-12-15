'use server';
// « Tout actualiser » (PASSAGE-FORCE-1215) : lance un passage dans le mode en vigueur (le même geste que « Lancer un passage » des Réglages, lot L15,
// ouvert à l'équipe et journalisé), puis ouvre l'écran de progression. Un passage déjà en cours depuis moins d'une heure n'est pas relancé : l'écran
// le suit.
import { and, desc, eq, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { journaliserLancement, noterIssueLancement, roleDe } from '../../../../store/reglages.ts';
import { passages } from '../../../../store/schema.ts';

export async function toutActualiser(_f: FormData): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  const { db } = base();
  const [enCours] = await db.select({ debut: passages.debut }).from(passages)
    .where(and(eq(passages.statut, 'en_cours'), sql`${passages.debut} >= ${new Date(Date.now() - 3_600_000).toISOString()}::timestamptz`)).orderBy(desc(passages.debut)).limit(1);
  if (enCours !== undefined) redirect(`/actualisation?depuis=${encodeURIComponent(enCours.debut.toISOString())}`);
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) redirect('/actualisation?refus=jeton_absent');
  const clic = new Date();
  const id = await journaliserLancement(db, { auteur: adresse, role, mode: 'courant' });
  const issue = await lancerPassage(jeton, 'courant');
  await noterIssueLancement(db, id, issue);
  redirect(`/actualisation?depuis=${encodeURIComponent(clic.toISOString())}&lancement=${issue}`);
}
