'use server';
// Server Actions des actions préparées par le service (H12 b, lot F ; store/gestes.ts, règle du clic lib/gestes-ecran.ts). Session relue côté serveur,
// ouvertes à toute personne autorisée (équipe ou administration) ; hors liste : renvoi vers /connexion avant toute lecture de la base.
// - Confirmer (« Annuler la commande », « C'est fait dans Shopify », « Créer le renvoi ») : case de confirmation exigée, puis la règle du clic relue
//   (position du réglage, pause, envois depuis l'application ; H13 : aucune preuve ne ferme un clic) ; fermée : rien n'est écrit, le motif revient à
//   l'écran. Une fiche née en automatique et restée sans clic (porte automatique fermée) se confirme par la même action (correction 16).
// - « Je refuse » (motif, 3 à 500 signes) et « Plus lieu d'être » (case) : toujours permis, rien ne part. « Clore : c'est vérifié » (case) sur une fiche
//   « À vérifier » passe par la même action (store/gestes.ts classerGesteSansObjet), retour `verifie`.
// - Constat (« Futurlog a fait le changement », « Futurlog dit que c'est trop tard », « Je reprends la main ») : « Futurlog a fait » passe par la même
//   règle (pour une adresse, il mène à l'attente du transporteur, puis à la réponse) ; les deux autres ne font rien partir. « Je reprends la main »
//   vaut aussi sur une étape qui attend (annulation à faire dans Shopify, transporteur, renvoi) : toujours permis, la fiche se clôt sans passage.
// L'application n'écrit ni dans Shopify ni chez Futurlog : un clic écrit l'état en base puis lance un passage `manuels` (lib/declencheur.ts, intention
// journalisée avant l'appel, comme l'envoi manuel) ; c'est jobs/actions.ts qui relit tout puis agit. Sans jeton de déclenchement : le créneau suivant.
// Retour par `?action=<code>` (liste fermée, components/fiche-geste.tsx).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur, lancerPassage } from '../../../lib/declencheur.ts';
import { clicDeFiche, clicPermis, reglagesClicDe } from '../../../lib/gestes-ecran.ts';
import type { ReglagesClic } from '../../../lib/gestes-ecran.ts';
import { CONSTATS_CLIC, CONSTATS_RENVOI, RENVOI_LIGNES_MAX } from '../../../../core/gestes.ts';
import type { ConstatClic, ConstatRenvoi, LigneRenvoi, TypeGeste } from '../../../../core/gestes.ts';
import { reglagesEnvoiManuel } from '../../../../store/db.ts';
import { classerGesteSansObjet, confirmerGeste, constaterGeste, lireGeste, noterRenvoiMain, preparerRenvoiReel, refuserGeste } from '../../../../store/gestes.ts';
import type { IssueClic } from '../../../../store/gestes.ts';
import { demanderBrouillon, tableBrouillonsPresente } from '../../../../store/brouillons-renvoi.ts';
import { commandeCiteeParLaDemande } from '../../../../store/commande-citee.ts';
import { variantesGardees } from '../../../../store/logistique.ts';
import { commandeARenvoyer, peutCreerBrouillon } from '../../../../connectors/shopify-renvoi.ts';
import { alertesDuRenvoi } from '../../../lib/renvoi-page.ts';
import { adresseShopify } from '../../../lib/business.ts';
import { lireAvecShopify } from '../../../lib/lecture-directe.ts';
import { articlesDeLaCommande, chercherArticles, erreursDesLignes, lignesSaisies } from '../../../lib/renvoi.ts';
import type { ArticleRenvoi, EtatRenvoi } from '../../../lib/renvoi-etat.ts';
import { GESTE } from '../../../lib/vocabulaire-equipe.ts';
import { RENVOI } from '../../../lib/vocabulaire-renvoi.ts';
import { journaliserLancementManuel, noterIssueLancement, reglagesAffiches, roleDe } from '../../../../store/reglages.ts';

async function membre(): Promise<string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
  return adresse;
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const entier = (f: FormData, nom: string): number | null => {
  const v = champ(f, nom);
  return /^\d{1,9}$/.test(v) ? Number(v) : null;
};
// Retour : la liste ou la page d'une demande, jamais une adresse libre.
const retourDe = (f: FormData): string => {
  const r = champ(f, 'retour');
  return /^\/(remboursements|dossiers\/\d{1,9})$/.test(r) ? r : '/remboursements';
};
const codeDe = (r: IssueClic, ok: string): string => (r.ok ? ok : r.code === 'simule' ? 'essai' : r.code === 'motif' ? 'motif_invalide' : r.code === 'constat' ? 'constat_inconnu' : r.code === 'auteur' ? 'introuvable' : r.code);

// Réglages relus juste avant d'écrire ; lecture en échec : null (la règle refuse, rien n'est écrit).
async function reglagesClic(type: TypeGeste): Promise<ReglagesClic | null> {
  try {
    const { db } = base();
    const [r, m] = await Promise.all([reglagesAffiches(db), reglagesEnvoiManuel(db)]);
    return reglagesClicDe(type, r, m); // les mêmes réglages que la fiche (lib/gestes-ecran.ts)
  } catch {
    return null;
  }
}

// Passage `manuels` après un clic qui fait avancer une action : rend vrai si GitHub l'a accepté (sinon le créneau suivant s'en charge).
async function lancerManuels(auteur: string): Promise<boolean> {
  const jeton = jetonDeclencheur(process.env);
  if (jeton === null) return false;
  const { db } = base();
  const id = await journaliserLancementManuel(db, { auteur });
  const issue = await lancerPassage(jeton, 'manuels');
  await noterIssueLancement(db, id, issue);
  return issue === 'accepte';
}

async function clic(f: FormData, faire: (id: number, auteur: string) => Promise<string>): Promise<never> {
  const auteur = await membre();
  const retour = retourDe(f);
  const id = entier(f, 'id');
  if (id === null) redirect(`${retour}?action=introuvable`);
  const code = await faire(id, auteur);
  revalidatePath('/', 'layout');
  redirect(`${retour}?action=${code}`); // hors de tout try : redirect lève NEXT_REDIRECT
}

export async function confirmerAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    if (champ(f, 'confirme') !== 'oui') return 'confirmation_requise';
    const { db } = base();
    const g = await lireGeste(db, id);
    if (g === null) return 'introuvable';
    if (g.simule) return 'essai';
    // H13 (correction 16) : une fiche née en automatique sans clic se confirme seulement quand la porte automatique est fermée à l'instant
    // (lib/gestes-ecran.ts clicDeFiche) ; porte ouverte, le service s'en charge seul : aucun clic n'est pris.
    if (g.etat !== 'a_confirmer' && !(g.etat === 'confirme' && g.confirmePar === null)) return 'deja';
    const permis = clicDeFiche(g, await reglagesClic(g.type));
    if (permis === null) return 'deja';
    if (!permis.permis) return permis.motif;
    if (g.etat === 'confirme' && permis.confirmer !== true) return 'deja';
    // Jamais deux colis, ni un colis chez une autre personne, sans l'avoir dit : relu au clic, la fiche a pu s'ouvrir avant (components/adresse-renvoi.tsx).
    if (g.type === 'renvoi') {
      const a = await alertesDuRenvoi(db, g);
      if (a.dejaRenvoyee !== null) return 'renvoi_deja_renvoyee'; // aucune case n'y change rien : jamais un second colis
      if ((a.brouillon || a.autreCliente) && champ(f, 'alertes_vues') !== 'oui') return 'renvoi_a_verifier';
    }
    const r = await confirmerGeste(db, id, auteur);
    if (!r.ok) return codeDe(r, 'confirme');
    return (await lancerManuels(auteur)) ? 'confirme' : 'confirme_attente';
  });
}

export async function refuserAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => codeDe(await refuserGeste(base().db, id, auteur, champ(f, 'motif')), 'refuse'));
}

export async function sansObjetAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    if (champ(f, 'confirme') !== 'oui') return 'confirmation_requise';
    const r = await classerGesteSansObjet(base().db, id, auteur);
    return r.ok && r.geste.detail === 'ambigu_verifie' ? 'verifie' : codeDe(r, 'sans_objet');
  });
}

export async function constaterAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    const constat = champ(f, 'constat');
    // H13, fin : « Renvoi créé à la main » n'est jamais un clic de constat (il exige le n° relu, noterRenvoiMainAction).
    if (!(CONSTATS_CLIC as readonly string[]).includes(constat)) return 'constat_inconnu';
    const { db } = base();
    const g = await lireGeste(db, id);
    if (g === null) return 'introuvable';
    if (g.simule) return 'essai';
    if (constat === 'futurlog_fait') {
      const permis = clicPermis(g.type, g.etape, 'futurlog_fait', await reglagesClic(g.type));
      if (!permis.permis) return permis.motif;
    }
    const r = await constaterGeste(db, id, auteur, constat as ConstatClic);
    if (!r.ok) return codeDe(r, 'constat');
    // Revue H13 (M10) : reprise sur une étape qui attendait (fiche close tout de suite) : rien à faire avancer, aucun passage lancé.
    if (r.geste.etat === 'sans_objet') return 'constat';
    return (await lancerManuels(auteur)) ? 'constat' : 'constat_attente';
  });
}

// « Renvoyer des articles » d'une demande (H13, fin §2.3 a ; RENVOI-ARTICLES-1228), en retour d'action : un refus garde la saisie et nomme la ligne en défaut.
// - « Préparer le renvoi » : fiche de renvoi réelle (store/gestes.ts preparerRenvoiReel : position, réglage de la perte, commande citée par la demande, tout
//   relu dans la même transaction). Rien ne part : la fiche attend « Créer le renvoi », ou le passage planifié en automatique (jamais pour une décision de
//   l'équipe). Aucun passage lancé : un passage `manuels` ferme la porte automatique.
// - « Préparer un brouillon dans Shopify » : demande écrite en base puis passage `manuels` ; c'est lui qui crée le brouillon (store/brouillons-renvoi.ts).
// L'application ne fait que lire Shopify : les articles de la commande, et le droit de créer un brouillon.
export async function preparerRenvoiAction(avant: EtatRenvoi, f: FormData): Promise<EtatRenvoi> {
  const auteur = await membre();
  const rendre = (e: Partial<EtatRenvoi> & Pick<EtatRenvoi, 'statut' | 'texte'>): EtatRenvoi => ({ erreurs: {}, malgre: null, lien: null, ...e, version: avant.version + 1 });
  const refus = (texte: string, e: Partial<EtatRenvoi> = {}): EtatRenvoi => rendre({ statut: 'refus', texte, ...e });
  const retour = (code: string): string => GESTE.retours[code as keyof typeof GESTE.retours]?.texte ?? GESTE.retourInconnu.texte;
  const dossierId = entier(f, 'dossier');
  if (dossierId === null) return refus(retour('renvoi_dossier_introuvable'));
  const brouillon = champ(f, 'geste') === 'brouillon';
  const constat = champ(f, 'constat');
  if (!brouillon && champ(f, 'confirme') !== 'oui') return refus(retour('confirmation_requise'));
  if (!brouillon && !(CONSTATS_RENVOI as readonly string[]).includes(constat)) return refus(retour('constat_inconnu'));
  const saisies = lignesSaisies(f);
  if (saisies.length === 0) return refus(retour('renvoi_sans_lignes'));
  if (saisies.length > RENVOI_LIGNES_MAX) return refus(RENVOI.tropDeLignes(RENVOI_LIGNES_MAX));
  const enDefaut = erreursDesLignes(saisies, null, null, !brouillon);
  if (Object.keys(enDefaut).length > 0) return refus(RENVOI.lignesEnDefaut, { erreurs: enDefaut });
  const { db } = base();
  // Le n° du formulaire n'est jamais cru : une commande que la demande ne cite pas n'est ni lue dans Shopify ni préparée.
  const commande = champ(f, 'commande') === '' ? null : champ(f, 'commande');
  if (commande !== null && !(await commandeCiteeParLaDemande(db, dossierId, commande))) return refus(brouillon ? RENVOI.retoursBrouillon.commande_inconnue : retour('renvoi_commande_inconnue'));
  const [lue, connues] = await Promise.all([
    commande === null ? null : lireAvecShopify(process.env, (config, jeton) => commandeARenvoyer(config, jeton, commande)),
    variantesGardees(db).then((v) => (v.lignes.length === 0 ? null : new Set(v.lignes.map((l) => l.sku))), () => null),
  ]);
  const articles = lue?.etat === 'ok' && lue.valeur !== null && lue.valeur.articles !== null ? articlesDeLaCommande(lue.valeur.articles).articles : null;
  const erreurs = erreursDesLignes(saisies, articles, connues, !brouillon);
  if (Object.keys(erreurs).length > 0) return refus(RENVOI.lignesEnDefaut, { erreurs });
  const lignes: LigneRenvoi[] = saisies.map((l) => ({ sku: l.sku, quantite: Number(l.quantite) }));
  const malgre = champ(f, 'malgre') === 'oui';
  const lien = (id: string | null | undefined): string | null => (id == null ? null : adresseShopify(process.env.SHOPIFY_STORE_HANDLE ?? '', { type: 'brouillon', id }));

  if (!brouillon) {
    const r = await preparerRenvoiReel(db, { dossierId, auteur, constat: constat as ConstatRenvoi, lignes, formulaire: { commande, malgreBrouillon: malgre } }, new Date());
    if (!r.ok) return refus(retour(r.code === 'auteur' ? 'introuvable' : `renvoi_${r.code}`), r.code === 'brouillon_existe' ? { malgre: 'brouillon', lien: lien(r.brouillonShopify) } : {});
    revalidatePath('/', 'layout');
    return rendre({ statut: 'ok', texte: retour(r.position === 'auto' ? 'renvoi_prepare_auto' : 'renvoi_prepare') });
  }
  if (commande === null) return refus(retour('renvoi_sans_commande'));
  const permis = clicPermis('renvoi', 'ordercreate', 'confirmer', await reglagesClic('renvoi'));
  if (!permis.permis) return refus(GESTE.bloque[permis.motif]);
  if (!(await tableBrouillonsPresente(db))) return refus(RENVOI.retoursBrouillon.indisponible);
  const droit = await lireAvecShopify(process.env, peutCreerBrouillon);
  if (droit.etat === 'ok' && droit.valeur === false) return refus(RENVOI.droitManquant);
  const r = await demanderBrouillon(db, { dossierId, commande, lignes, auteur, malgre });
  if (!r.ok) {
    if (r.code === 'brouillon_existe') return refus(RENVOI.retoursBrouillon.brouillon_existe, { malgre: 'brouillon', lien: lien(r.brouillonShopify) });
    if (r.code === 'renvoi_existe') return refus(RENVOI.retoursBrouillon.renvoi_existe, { malgre: 'renvoi' });
    if (r.code === 'brouillon_attend' || r.code === 'commande_inconnue') return refus(RENVOI.retoursBrouillon[r.code]);
    return refus(retour(r.code === 'auteur' ? 'introuvable' : `renvoi_${r.code}`));
  }
  const lance = await lancerManuels(auteur);
  revalidatePath('/', 'layout');
  return rendre({ statut: 'ok', texte: lance ? RENVOI.retoursBrouillon.ok : RENVOI.retoursBrouillon.ok_attente });
}

// « Ajouter un article » : recherche dans le relevé des variantes de la boutique (base seule) ; null : relevé vide ou illisible.
export async function chercherArticlesAction(saisie: string): Promise<ArticleRenvoi[] | null> {
  await membre();
  const v = await variantesGardees(base().db).catch(() => null);
  return v === null || v.lignes.length === 0 ? null : chercherArticles(v.lignes, String(saisie).slice(0, 100));
}

// H13, fin (§2.3 f) : preuve du premier orderCreate absente, une personne a créé le renvoi dans Shopify et donne son n° : noté sur la fiche (constat
// `renvoi_cree_main`, store/gestes.ts noterRenvoiMain) ; le passage `manuels` relit ce renvoi dans Shopify (montant nul, même cliente, articles) avant
// la T47 ; non conforme, le n° est effacé et redemandé.
export async function noterRenvoiMainAction(f: FormData): Promise<void> {
  await clic(f, async (id, auteur) => {
    const { db } = base();
    const g = await lireGeste(db, id);
    if (g === null) return 'introuvable';
    if (g.simule) return 'essai';
    if (g.type !== 'renvoi' || g.etape !== 'renvoi_shopify_main') return 'deja';
    const r = await noterRenvoiMain(db, id, auteur, champ(f, 'numero'));
    if (!r.ok) return r.code === 'auteur' ? 'introuvable' : `renvoi_main_${r.code}`;
    return (await lancerManuels(auteur)) ? 'renvoi_note' : 'renvoi_note_attente';
  });
}
