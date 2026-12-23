'use server';
// « Actualiser » d'un dossier (Simon, 2026-12-15 : « l'instantanéité c'est le temps de chargement, pas la donnée ») : la page lit la base sans attendre ;
// ce bouton relit tout de suite les conversations Gmail du dossier, les garde en base, puis la page se recharge (Shopify relu au rendu).
// ACTUALISER-TRAITE-1223 (Brow.X, 2026-12-23 : « en cliquant sur Actualiser, le service serait en mesure de traiter automatiquement la demande ») : si la
// cliente attend une réponse, un passage `fil` est lancé pour cette seule conversation : il relit Futurlog et Shopify, puis traite la demande selon les réglages.
// Mêmes contrôles que « Relancer le flux » (lib/relance-fil.ts) ; un refus n'est pas une erreur ici : la page est seulement à jour.
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { lireFils } from '../../../../lib/lecture-directe.ts';
import { eq, inArray } from 'drizzle-orm';
import { jetonDeclencheur, lancerPassage } from '../../../../lib/declencheur.ts';
import { outilsEnvoiManuelReels } from '../../../../lib/envoi-manuel.ts';
import { controlerRelance, depotRelanceReel } from '../../../../lib/relance-fil.ts';
import { ACTUALISER } from '../../../../lib/vocabulaire-repondre.ts';
import { filsReprisEnAttente } from '../../../../../store/dernier-auteur.ts';
import { fils } from '../../../../../store/schema.ts';
import { cleActivite, cleClientDossier, cleNom } from '../../../../lib/lecture-gardee.ts';
import type { ClientShopify, FilAffiche } from '../../../../lib/lecture-directe.ts';
import { lireLectureGardee } from '../../../../../store/lectures-gardees.ts';
import { lecturesGardees } from '../../../../../store/schema-fils.ts';
import { identiteDuDossier } from '../../../../../store/identite.ts';
import { journaliserRelanceFil, noterIssueLancement, relanceRecente, roleDe } from '../../../../../store/reglages.ts';
import type { Role } from '../../../../../store/reglages.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';

// Shopify : les lectures gardées du dossier sont oubliées ; la page les relit en direct (squelette pendant la lecture) et les garde de nouveau.
async function oublierShopify(db: ReturnType<typeof base>['db'], dossierId: number): Promise<void> {
  const client = await lireLectureGardee<ClientShopify>(db, cleClientDossier(dossierId)).catch(() => null);
  const identite = await identiteDuDossier(db, dossierId).catch(() => null);
  const cles = [cleClientDossier(dossierId), ...(client?.valeur.client?.id ? [cleActivite(client.valeur.client.id)] : []), ...(identite?.clientShopifyId ? [cleNom(identite.clientShopifyId)] : [])];
  await db.delete(lecturesGardees).where(inArray(lecturesGardees.cle, cles)).catch(() => {});
}

const DELAI_ENTRE_RELANCES_MS = 5 * 60_000;

// La conversation à traiter : celle où la cliente attend (mêmes gardes que la reprise du service), sinon la plus récente si son dernier message est neuf.
async function filATraiter(db: ReturnType<typeof base>['db'], ids: string[], lus: FilAffiche[]): Promise<string | null> {
  const [attend] = await filsReprisEnAttente(db, 1, new Date(), ids);
  if (attend !== undefined) return attend;
  const dernier = lus.flatMap((f) => f.messages.filter((m) => !m.brouillon).map((m) => ({ fil: f.id, id: m.id, date: m.date }))).sort((a, b) => b.date - a.date)[0];
  if (dernier === undefined) return null;
  const [connu] = await db.select({ message: fils.dernierMessage }).from(fils).where(eq(fils.id, dernier.fil));
  return connu !== undefined && connu.message === dernier.id ? null : dernier.fil;
}

// Rend la phrase à afficher ; `null` : rien à traiter.
async function lancerTraitement(db: ReturnType<typeof base>['db'], q: { adresse: string; role: Role; dossierId: number; ids: string[]; lus: FilAffiche[] }): Promise<string | null> {
  const filId = await filATraiter(db, q.ids, q.lus);
  if (filId === null) return null;
  if (await relanceRecente(db, filId, new Date(Date.now() - DELAI_ENTRE_RELANCES_MS))) return ACTUALISER.enCours;
  const controle = await controlerRelance(depotRelanceReel(db), outilsEnvoiManuelReels(process.env), { role: q.role, confirme: true, dossierId: q.dossierId, filId });
  if (!controle.ok) return null;
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return null;
  const id = await journaliserRelanceFil(db, { auteur: q.adresse, role: q.role, filId });
  const issue = await lancerPassage(jeton, { mode: 'fil', fil: filId });
  await noterIssueLancement(db, id, issue);
  return issue === 'accepte' ? ACTUALISER.lance : ACTUALISER.nonLance;
}

export interface EtatActualiserDossier { phrase: string | null }

export async function actualiserDossier(_e: EtatActualiserDossier, f: FormData): Promise<EtatActualiserDossier> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  const brut = f.get('dossier');
  if (typeof brut !== 'string' || !/^\d{1,9}$/.test(brut)) return { phrase: null };
  const { db } = base();
  const vue = await dossier(lecteurSql(db), Number(brut)).catch(() => null);
  if (vue === null) return { phrase: 'Demande introuvable.' };
  let traitement: string | null = null;
  if (vue.fils.length > 0) {
    const r = await lireFils(process.env, vue.fils, { garde: { db, differer: after }, forcer: true });
    if (r.etat !== 'ok' || r.valeur.manquants.length > 0) {
      await oublierShopify(db, Number(brut));
      revalidatePath('/', 'layout');
      return { phrase: 'Gmail n’a pas répondu pour tous les messages : la page montre la dernière version gardée. Réessayez dans un instant.' };
    }
    traitement = await lancerTraitement(db, { adresse, role, dossierId: Number(brut), ids: vue.fils, lus: r.valeur.fils }).catch(() => ACTUALISER.nonLance);
  }
  await oublierShopify(db, Number(brut));
  revalidatePath('/', 'layout'); // un message lu peut changer la catégorie de la demande : compteurs du menu et onglets relus aussi
  return { phrase: traitement ?? ACTUALISER.aJour };
}
