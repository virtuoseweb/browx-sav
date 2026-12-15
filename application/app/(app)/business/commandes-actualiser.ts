'use server';
// Nommé commandes-actualiser.ts (et non actions.ts) comme les autres actions de l'application : la garde de jobs/passage.test.ts réserve tout import
// d'un module « actions » à jobs/actions.ts (écritures externes).
// Server action « Actualiser » de Mes chiffres (§K.2) : relit tout de suite les commandes récentes par jobs/ventes-actualiser.ts (lecture Shopify seule,
// anti-rafale de 120 s en base pour toute l'équipe, verrou commun avec le cron). Une garde de page ne protège pas une action : la session et le rôle
// d'équipe sont vérifiés avant toute lecture, dans actualiserAvec (lib/chiffres-donnees.ts, testé). Aucune relance automatique : un appel = au plus une relecture.
import { revalidatePath } from 'next/cache';
import { configShopify } from '../../../lib/lecture-directe.ts';
import { actualiserAvec } from '../../../lib/chiffres-donnees.ts';
import type { EtatActualiser } from '../../../lib/chiffres-donnees.ts';
import { roleCourant } from '../../../lib/role.ts';
import { lectureCourteShopify } from '../../../lib/business.ts';
import { base } from '../../../lib/base.ts';
import { oublierLecturesShopifyChiffres } from '../../../../store/lectures-gardees.ts';
import { hacheurDeLEnvironnement } from '../../../../store/ventes.ts';
import { actualiserVentes } from '../../../../jobs/ventes-actualiser.ts';

export type { EtatActualiser } from '../../../lib/chiffres-donnees.ts';

export async function actualiser(precedent: EtatActualiser, _f: FormData): Promise<EtatActualiser> {
  return actualiserAvec({
    role: roleCourant,
    relire: (maintenant) => actualiserVentes({ url: process.env.DATABASE_URL ?? '', config: configShopify(process.env), hacheur: hacheurDeLEnvironnement(), maintenant }),
    // Les chiffres gardés (mémoire du processus et base) sont oubliés : la page suivante relit Shopify, jamais les mêmes chiffres qu'avant le clic.
    rafraichir: async () => { lectureCourteShopify.vider(); await oublierLecturesShopifyChiffres(base().db).catch(() => {}); revalidatePath('/business', 'layout'); },
    journal: (ligne) => console.error(ligne),
  }, precedent, new Date());
}
