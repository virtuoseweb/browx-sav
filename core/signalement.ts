// Signalements (Simon, 2026-11-24, verbatim : « Il y a trop de blocage qui empêche le service de bien tourner. Lorsqu'il y a plainte/menace le système
// doit répondre convenablement. On ne doit pas bloquer un montant cité, un paiement contesté ou une plainte, c'est normal de pouvoir y répondre. »).
// Le routeur lit le signalement (core/route/lexiques.ts signalementLu) et le pose au diagnostic de toute sortie, sans jamais s'y arrêter. Ce module, UN
// point unique joué par le passage après toute la chaîne (routeur, moteur, base, recours ; jobs/passage.ts, avant la décision), en tire :
//  - l'urgence : le dossier est marqué urgent et signalé à l'équipe ;
//  - la route du jour : l'exception (l'équipe lit ; en ombre, la route simulée reste la réponse de fond) ;
//  - EXCEPTION, la menace seule, sans litige (avis négatif, signalement, mise en demeure ; Simon, 2026-12-01 soir, point 19 : « le service répond à la demande, poli et
//    courtois ») : ni urgence ni route du jour forcées, la route calculée pour la demande de fond s'applique (une exception née d'une autre raison y reste) ;
//    l'accusé T141 est fusionné comme pour les autres. Le litige (`litigeLu`), la consigne, l'expéditeur non authentifié et le fil repris restent à l'équipe ;
//  - l'accusé : la réponse de fond est fusionnée avec l'accusé du signalement (T140 à T143, accusé d'abord : core/fusion.ts), sauf s'il est déjà parti
//    dans le dossier (jamais deux fois le même modèle), si la réponse est déjà l'accusé ou si la sortie porte déjà une fusion de deux demandes (compté).
// `codeMessage` reste la réponse de fond (son flux et ses actions), `diagnostic.fusion` porte les deux codes. Feuille sans base ni appel d'IA.
// Ce qui reste fermé ne change pas : santé, non authentifié, automate, rebond, notre adresse, consigne, texte masqué, pièces (exclusions et vetos d'avant).
import { memeModele } from './suite.ts';
import type { CodeMessage, Entree, Intention, Sortie } from './route/types.ts';

export type Signalement = NonNullable<Sortie['diagnostic']['signalement']>;
// Accusé de chaque signalement : (a) plainte ou mécontentement, (b) menace (avis, avocat, association, signalement), (c) paiement contesté ou opposition
// bancaire, (d) montant cité ou double prélèvement supposé. La demande directe de remboursement garde T111 (accusé et fiche « sans règle »).
export const ACCUSES_SIGNALEMENT: Readonly<Record<Signalement, string>> = { plainte: 'T140', menace: 'T141', paiement_conteste: 'T142', montant: 'T143' };
export const CODES_SIGNALEMENT: readonly string[] = Object.values(ACCUSES_SIGNALEMENT);

// Accusé seul d'une exception signalée, EN OMBRE SEULEMENT (VOIEC-SECONDE-1124, point 5 : `signalement_sans_reponse_exception` 12 au neuvième rejeu).
// Cause : traiterSignalement ne fusionne l'accusé que devant une réponse de fond ; une exception sans code n'en a pas, et la simulation restait sans
// réponse (bloquée) alors que l'accusé T140 à T143 n'exige que le signalement lu, un expéditeur authentifié sans Reply-To différent (fiches du
// catalogue). Ici, jamais dans le passage réel (jobs/ombre-humain.ts seul, route du jour inchangée) : la simulation porte l'accusé quand aucune autre
// réponse (base, voie C) n'existe, sauf exclusion dure (`dure`, santé, consigne, texte masqué, pièces, automate, rebond, notre adresse, non
// authentifié), dossier Futurlog ouvert, ou accusé déjà parti dans le dossier (jamais deux fois le même modèle).
export function accuseSeulOmbre(sortie: Readonly<Sortie>, entree: Readonly<Entree> | null | undefined, dure: string | null): CodeMessage | null {
  const s = sortie.diagnostic.signalement;
  if (s === undefined || sortie.route !== 'exception' || dure !== null || entree == null) return null;
  if (entree.fil.dossier !== null || entree.fil.dossierDejaTicket || entree.fil.numeroDossier !== null) return null;
  if (entree.expediteur.authentifie !== true || entree.expediteur.replyToDifferent !== false) return null;
  const accuse = ACCUSES_SIGNALEMENT[s];
  const envoyes = [...entree.historiqueEnvois.map((h) => h.modele), ...(entree.fil.modeleDejaEnvoye === null ? [] : [entree.fil.modeleDejaEnvoye])];
  return memeModele(accuse, envoyes) ? null : accuse as unknown as CodeMessage;
}

export function traiterSignalement(sortie: Sortie, entree: Entree | null, compter: (cle: string) => void = () => {}): Sortie {
  const s = sortie.diagnostic.signalement;
  if (s === undefined) return sortie;
  compter(`signalement_${s}`);
  const accuse = ACCUSES_SIGNALEMENT[s];
  const code = sortie.codeMessage;
  let diagnostic = sortie.diagnostic;
  if (sortie.route !== 'exception' && sortie.route !== 'aucune_action' && code !== null && !CODES_SIGNALEMENT.includes(code)) {
    const envoyes = entree === null ? [] : [...entree.historiqueEnvois.map((h) => h.modele), ...(entree.fil.modeleDejaEnvoye === null ? [] : [entree.fil.modeleDejaEnvoye])];
    if (memeModele(accuse, envoyes)) compter('signalement_accuse_deja_envoye');
    else if (diagnostic.fusion !== undefined) compter('signalement_accuse_fusion_pleine');
    else {
      const intention: Intention = entree?.A?.intention ?? entree?.B?.intention ?? 'autre_sav';
      diagnostic = { ...diagnostic, fusion: { codes: [accuse as unknown as CodeMessage, code], intentions: [intention, intention] } };
      compter('signalement_accuse_fusionne');
    }
  } else if (code !== null && CODES_SIGNALEMENT.includes(code)) compter('signalement_accuse_seul');
  else compter(`signalement_sans_reponse_${sortie.route === 'exception' ? 'exception' : 'cloture'}`);
  if (s === 'menace' && diagnostic.signalementLitige !== true) return { ...sortie, diagnostic };
  return { ...sortie, routeAujourdhui: 'exception', urgente: true, diagnostic };
}
