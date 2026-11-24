// Module Marketing (lot M1, Simon, 2026-11-24 ; docs/application.md §3 ter) : règles pures, communes à tout e-commerce, sans lecture ni envoi.
//  - Texte d'une campagne : écrit par l'équipe, ou repris d'un e-mail « prêt » de l'atelier de contenu (lot M2 : écrit avec l'agent, checklist
//    respectée, relu et enregistré par l'équipe, jamais envoyé sans planification), seule variable `{prenom}` ; un marqueur « [à personnaliser : …] » restant est refusé
//    (core/a-personnaliser.ts, même garde que l'envoi) ; sujet sur une ligne.
//  - Rendu : `{prenom}` remplacé par le prénom Shopify s'il est sûr (lettres, espaces, apostrophe, trait d'union, 40 caractères au plus) ; sinon la
//    variable est retirée avec l'espace qui la précède (« Bonjour {prenom}, » devient « Bonjour, »), jamais « Bonjour , » ni une valeur inventée.
//  - Pied de chaque e-mail : une phrase et le lien de désinscription, ajoutés par le code (l'équipe ne peut pas les retirer).
//  - Jeton de désinscription : `<id du destinataire>.<HMAC tronqué>` (core/hachage.ts, domaine séparé) ; aucune adresse ni donnée de cliente dans l'URL.
//  - Exclusions, une raison par destinataire, dans un ordre fixe (la première qui s'applique est comptée).
import { timingSafeEqual } from 'node:crypto';
import { hmac } from './hachage.ts';
import { porteUnMarqueur } from './a-personnaliser.ts';

export const VARIABLE_PRENOM = '{prenom}';
export type RefusTexte = 'intitule_vide' | 'intitule_long' | 'sujet_vide' | 'sujet_long' | 'sujet_sur_une_ligne' | 'contenu_vide' | 'contenu_long' | 'variable_inconnue' | 'a_personnaliser';
export const LIMITES_TEXTE = { intitule: 80, sujet: 150, contenu: 5000 } as const;

export interface TexteCampagne { intitule: string; sujet: string; contenu: string }

// Texte normalisé (fins de ligne, espaces de bordure) ou le premier refus.
export function validerTexteCampagne(t: TexteCampagne): { ok: true; texte: TexteCampagne } | { ok: false; refus: RefusTexte } {
  const intitule = t.intitule.trim();
  const sujet = t.sujet.trim();
  const contenu = t.contenu.replace(/\r\n?/g, '\n').trim();
  if (intitule === '') return { ok: false, refus: 'intitule_vide' };
  if (intitule.length > LIMITES_TEXTE.intitule) return { ok: false, refus: 'intitule_long' };
  if (sujet === '') return { ok: false, refus: 'sujet_vide' };
  if (sujet.length > LIMITES_TEXTE.sujet) return { ok: false, refus: 'sujet_long' };
  if (/[\r\n]/.test(sujet)) return { ok: false, refus: 'sujet_sur_une_ligne' };
  if (contenu === '') return { ok: false, refus: 'contenu_vide' };
  if (contenu.length > LIMITES_TEXTE.contenu) return { ok: false, refus: 'contenu_long' };
  for (const champ of [sujet, contenu]) {
    if (/[{}]/.test(champ.replaceAll(VARIABLE_PRENOM, ''))) return { ok: false, refus: 'variable_inconnue' };
    if (porteUnMarqueur(champ)) return { ok: false, refus: 'a_personnaliser' };
  }
  return { ok: true, texte: { intitule, sujet, contenu } };
}

const PRENOM_SUR = /^[\p{L}][\p{L}' -]{0,39}$/u;
export const prenomSur = (prenom: string | null): string | null => {
  const p = prenom?.trim().replace(/\s+/g, ' ') ?? '';
  return PRENOM_SUR.test(p) ? p : null;
};

export function rendreTexte(texte: string, prenom: string | null): string {
  const p = prenomSur(prenom);
  return p !== null ? texte.replaceAll(VARIABLE_PRENOM, p) : texte.replace(/[ \t]?\{prenom\}/g, '');
}

export const PHRASE_PIED = 'Vous recevez cet e-mail car votre adresse est inscrite aux actualités de Brow.X Professionnel. Pour ne plus les recevoir, en un clic :';

export const lienDesinscription = (urlPublique: string, jeton: string): string => `${urlPublique.replace(/\/+$/, '')}/desinscription/${jeton}`;
// Adresse de l'en-tête List-Unsubscribe (RFC 8058, POST « un clic ») : un chemin à part, que le GET ne fait jamais agir.
export const lienUnClic = (urlPublique: string, jeton: string): string => `${lienDesinscription(urlPublique, jeton)}/confirmer`;

export function corpsAvecPied(contenuRendu: string, lien: string): string {
  return `${contenuRendu}\n\n--\n${PHRASE_PIED}\n${lien}\n`;
}

// URL publique de l'application (MARKETING_URL_PUBLIQUE) : https, un hôte, sans chemin de requête ni fragment ; sinon null (envoi réel refusé).
export function urlPubliqueValide(brute: string | undefined): string | null {
  const v = brute?.trim() ?? '';
  if (v === '' || v.startsWith('REMPLACER_')) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.search !== '' || u.hash !== '' || u.username !== '' || u.password !== '') return null;
    return v.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// --- Jeton de désinscription ---
const DOMAINE_JETON = 'marketing-desinscription:';
const signature = (id: number): string => hmac(`${DOMAINE_JETON}${id}`).slice(0, 32);
export const jetonDesinscription = (destinataireId: number): string => {
  if (!Number.isSafeInteger(destinataireId) || destinataireId < 1) throw new Error('destinataire invalide');
  return `${destinataireId}.${signature(destinataireId)}`;
};
// Identifiant du destinataire d'un jeton bien signé, sinon null (jeton falsifié, tronqué, d'une autre clé).
export function idDuJeton(jeton: string): number | null {
  const m = /^([1-9]\d{0,9})\.([0-9a-f]{32})$/.exec(jeton);
  if (m === null) return null;
  const id = Number(m[1]);
  const attendu = Buffer.from(signature(id), 'utf8');
  const recu = Buffer.from(m[2]!, 'utf8');
  return attendu.length === recu.length && timingSafeEqual(attendu, recu) ? id : null;
}

// --- Exclusions ---
// Ordre fixe : la première raison qui s'applique est comptée (un destinataire n'a qu'une issue).
export const RAISONS_EXCLUSION = ['introuvable', 'adresse_invalide', 'adresse_boite', 'non_abonnee', 'opposition', 'dossier_ouvert', 'frequence'] as const;
export type RaisonExclusion = (typeof RAISONS_EXCLUSION)[number];

export interface FaitsDestinataire {
  trouvee: boolean; // la fiche Shopify existe encore
  adresseValide: boolean;
  adresseBoite: boolean; // l'adresse de la boîte SAV elle-même
  abonnee: boolean; // consentement Shopify `SUBSCRIBED`, relu
  opposee: boolean; // désinscrite chez nous
  dossierOuvert: boolean; // un dossier SAV ouvert pour cette adresse
  recemment: boolean; // un e-mail marketing déjà parti dans la fenêtre de fréquence
}

export function exclusionDe(f: FaitsDestinataire): RaisonExclusion | null {
  if (!f.trouvee) return 'introuvable';
  if (!f.adresseValide) return 'adresse_invalide';
  if (f.adresseBoite) return 'adresse_boite';
  if (!f.abonnee) return 'non_abonnee';
  if (f.opposee) return 'opposition';
  if (f.dossierOuvert) return 'dossier_ouvert';
  if (f.recemment) return 'frequence';
  return null;
}

// Jours nécessaires au quota : 600 destinataires à 30 par jour = 20 jours.
export const joursPourQuota = (destinataires: number, quota: number): number => (destinataires <= 0 || quota <= 0 ? 0 : Math.ceil(destinataires / quota));
