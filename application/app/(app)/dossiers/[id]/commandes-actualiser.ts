'use server';
// « Actualiser » d'un dossier (Simon, 2026-12-15 : « l'instantanéité c'est le temps de chargement, pas la donnée ») : la page lit la base sans attendre ;
// ce bouton relit tout de suite les conversations Gmail du dossier, les garde en base, puis la page se recharge (Shopify et Futurlog relus au rendu).
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { lireFils } from '../../../../lib/lecture-directe.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';

export interface EtatActualiserDossier { phrase: string | null }

export async function actualiserDossier(_e: EtatActualiserDossier, f: FormData): Promise<EtatActualiserDossier> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  const brut = f.get('dossier');
  if (typeof brut !== 'string' || !/^\d{1,9}$/.test(brut)) return { phrase: null };
  const { db } = base();
  const vue = await dossier(lecteurSql(db), Number(brut)).catch(() => null);
  if (vue === null) return { phrase: 'Demande introuvable.' };
  if (vue.fils.length > 0) {
    const r = await lireFils(process.env, vue.fils, { garde: { db, differer: after }, forcer: true });
    if (r.etat !== 'ok' || r.valeur.manquants.length > 0) {
      revalidatePath(`/dossiers/${brut}`);
      return { phrase: 'Gmail n’a pas répondu pour tous les messages : la page montre la dernière version gardée. Réessayez dans un instant.' };
    }
  }
  revalidatePath(`/dossiers/${brut}`);
  return { phrase: 'À jour.' };
}
