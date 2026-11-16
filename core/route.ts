// Routeur déterministe de Brow.X (docs/routage.md §2 à §5). Fonction pure : aucun I/O, aucune horloge implicite
// (l'instant est `entree.contexte.maintenant`). Le classifieur ne décide pas : il produit des données ; la route
// vient du code, des vetos, des signaux, de la concordance A = B, des données réelles, de la table du §3, de
// l'information manquante du §4 et de la checklist du §5. Toute incertitude devient une exception, jamais une action, sauf
// le doute que la demande de précision T9 peut lever (point 9, Simon, 2026-11-10 : §4 point 7).
import {
  ENLEVEMENT_AU_PLUS_TARD_MIN,
  memeJourParis,
  estJourOuvre,
  minutesDansLaJournee,
  partiesParis,
  prochainEnvoi,
  prochainPassage,
} from './route/calendrier.ts';
import { FORMULES_CLOTURE, langueDetectee, langueHorsListe, lire, MOTS_COMMERCIAUX, preuveDemandeRetour } from './route/lexiques.ts';
import type { Familles } from './route/lexiques.ts';
import {
  chiffres,
  codesPostaux,
  formaterNumero,
  numeroSeul,
  numerosLarges,
  numerosNus,
  numerosStricts,
  referencesTemporelles,
} from './route/numero.ts';
import { lienSuiviConforme } from './route/lien-suivi.ts';
import { contexteDesPieces, issueDesPieces } from './route/pieces.ts';
import { compterMots, jetons, motif, plier, contient } from './route/texte.ts';
import { INTENTIONS, MESSAGES_BLOQUES, MODELES, SIGNAUX, SOUS_TYPES_LUS } from './route/types.ts';
import type {
  AutreCommande,
  CodeAction,
  CodeMessage,
  CommandeLue,
  Diagnostic,
  Entree,
  Intention,
  Route,
  Signal,
  Sortie,
  Manque,
  SortieClassifieur,
} from './route/types.ts';

export * from './route/types.ts';

// --- Constantes de la spec ---
const FENETRE_R6_JOURS = 15; // N : valeur de départ, à recaler avec M1 (R6)
const IMMOBILE_N_JO = 2; // N = 2 jours ouvrés (§3.1, ligne C, Brow.X, 2026-11-10, point 7)
const RECENT_N_JO = 2; // N = 2 jours ouvrés : « mouvement récent » de la ligne B, T11 (Simon, 2026-11-15, à confirmer par Brow.X) ; strictement moins de N
// T10 : garde d'âge de la ligne A du §3.1 (« créée il y a 15 jours au plus »), la fenêtre R6 en JOURS CALENDAIRES (date de création Shopify, comme
// R5 et R6), non les jours ouvrés des seuils de suivi ; au-delà, une commande « en préparation » est une anomalie, pas un message d'attente.
const COMMANDE_EN_PREPARATION_MAX_JOURS = FENETRE_R6_JOURS;
const PIECE_MIN_KO = 30; // R12 d
const MOTS_MAX_REPRISE = 25; // R3
const MOTS_COURT = 20; // « message court » du veto de sans_demande (§2.1) : seuil nommé
const CARRIER_CONNU = /^(?:GLS_|GLD_|DPD_|DPC_|MRE|CPR|UPS|CHR|COL|DHL)/; // flux-livre-non-recu.md §5
const STATE_CODES_CONNUS: readonly number[] = [1, 6, 25, 30, 40, 55, 60, 70, 90]; // C15
// T12 (« votre colis est disponible au point relais, récupérez-le ») est faux pour une cliente qui dit ne pas pouvoir le retirer :
// code de retrait absent, colis introuvable ou refusé au relais, déplacement déjà fait (diagnostic du 2026-11-16, 5 tournures sur 5
// menaient à T12). Garde propre à T12, sans annulation par négation (« pas reçu le code » doit bloquer) ; un retrait possible garde T12.
const RETRAIT_EN_DIFFICULTE: readonly RegExp[] = [
  'code* retrait|retirer|recuper*|recup|colis',
  'code* de|du|pour retrait|retirer|recuper*|recup|colis',
  'code* pour le|la|les retirer|recuper*',
  'sans|aucun code*',
  'pas de|le|du|mon code*',
  'pas|jamais recu|eu le|de|du|mon code*',
  'refus*',
  'introuvable*',
  'ne le|la|les trouv*|retrouv* pas',
  'pas ete trouv*|retrouv*',
  'ne la|lont|lavait|lavaient pas',
  'narriv*|arriv* pas a recuper*|retir*',
  'narriv*|arriv* pas a le|la|les recuper*|retir*',
  'impossible de recuper*|retir*',
  'impossible de le|la|les recuper*|retir*',
  'pas pu|reussi recuper*|retir*',
  'pas pu le|la|les recuper*|retir*',
  'pas reussi a recuper*|retir*',
  'pas reussi a le|la|les recuper*|retir*',
  'peux|peut|pouvons|peuvent pas recuper*|retir*',
  'peux|peut|pouvons|peuvent pas le|la|les recuper*|retir*',
  'suis|sommes|etais|etions alle|allee|alles|allees|passe|passee|passes|passees|rendu|rendue|rendus|rendues|deplace|deplacee|deplaces|deplacees',
  'pickup|collection code*',
  'pick up code*',
  'no code*',
  'codigo* de recogida|retiro',
  'sin codigo*',
  'no lo|la encuentran|encuentra|encuentro',
  'codice* di ritiro',
  'codice* ritiro',
  'senza codice*',
  'abholcode*|abholnummer*',
  'kein|keinen code*',
].map((m) => motif(m));

// R12 d : tant que connectors/gmail.ts ne lit pas la taille des images en ligne, CLOS est désactivé (tout « Merci »
// va en exception aujourd'hui) ; la route cible reste aucune_action.
const CLOS_ACTIF = false;

const COMPATIBLES: Record<string, readonly Intention[] | 'toutes'> = {
  'Livraison / Suivi de colis': ['suivi_colis', 'livre_non_recu', 'point_relais', 'annulation', 'modification'],
  'Produit manquant ou erreur de commande': ['erreur_preparation', 'retractation', 'produit_defectueux', 'annulation'],
  'Retour / Remboursement': ['retractation', 'suivi_retour', 'produit_defectueux', 'erreur_preparation', 'annulation'],
  'Partenariat / Collaboration': ['hors_perimetre'],
  'Autre demande': 'toutes',
  'Question sur un produit': 'toutes',
};

// Signaux de R8 qui bloquent chaque action (spec R8, §5.3).
const BLOQUE_PAR: Record<'suivi' | 'T3' | 'T4' | 'T6' | 'T7', readonly Signal[]> = {
  suivi: ['evenement_transporteur', 'autre_commande', 'sante'],
  T3: ['defaut', 'sante', 'retour_deja_poste', 'parcours_deja_tente', 'colis_recu_sans_contenu', 'autre_commande', 'evenement_transporteur'],
  T4: [...SIGNAUX],
  T6: ['colis_recu_sans_contenu', 'autre_commande', 'sante'],
  T7: ['colis_recu_sans_contenu', 'verifications_deja_faites', 'autre_commande', 'evenement_transporteur', 'sante'],
};

// Point 9 (§4 point 7) : un doute ne mène à T9 que si la reprise peut aboutir. C11 interdit T4, T6 et T7 après T9 :
// seules ces intentions restent joignables, et seules leurs familles propres du §2.1 peuvent être levées par la reprise.
const JOIGNABLES_APRES_T9: readonly Intention[] = ['suivi_colis', 'retractation'];
const FAMILLES_ADMISES_T9: readonly string[] = ['autoErreur', 'nonReception'];
// Constat 7 généralisé : dans une divergence, chaque lecture doit être joignable après T9 ou sans flux. Une lecture sans
// flux, si elle est juste, mène après la reprise à l'équipe sans contradiction ; produit_defectueux non : un défaut est une
// plainte que l'équipe lit sans question préalable (sondes PA1b, PA2). erreur_preparation mènerait à T4, interdit (C11).
const SANS_FLUX_ADMIS_T9: readonly Intention[] = [
  'annulation', 'modification', 'facture', 'point_relais', 'autre_sav', 'hors_perimetre', 'sans_demande', 'suivi_retour',
];
// Lecture admise face à une T9 : joignable après T9 ou sans flux admise. Vaut pour les divergences (divergence_non_joignable)
// comme pour A = B (t9_reprise_impossible, §4 bis.1 « Question inutile »).
const admiseT9 = (i: Intention): boolean => JOIGNABLES_APRES_T9.includes(i) || SANS_FLUX_ADMIS_T9.includes(i);
// Seuls les sous-types lus par le routeur comptent (concordance, R8) ; les autres valent null. Casse, espaces et tirets normalisés :
// « Colis_Vide » chez un seul classifieur reste un veto, jamais une concordance silencieuse.
const sousTypeLu = (st: string | null): string | null => {
  const n = st?.trim().toLowerCase().replace(/[\s-]+/g, '_') ?? null;
  return n !== null && SOUS_TYPES_LUS.includes(n) ? n : null;
};

// Libellés de la même liste dans les langues de la boutique (es, en, it, de), relevés sur la page contact le 2026-11-10.
const TRADUCTIONS: Record<keyof typeof COMPATIBLES, readonly string[]> = {
  'Livraison / Suivi de colis': ['Envío / Seguimiento del paquete', 'Delivery / Parcel tracking', 'Consegna / Tracciamento pacco', 'Lieferung / Sendungsverfolgung'],
  'Produit manquant ou erreur de commande': ['Producto faltante o error en el pedido', 'Missing product or order error', "Prodotto mancante o errore nell'ordine", 'Fehlendes Produkt oder Bestellfehler'],
  'Retour / Remboursement': ['Devolución / Reembolso', 'Return / Refund', 'Reso / Rimborso', 'Rücksendung / Erstattung'],
  'Partenariat / Collaboration': ['Colaboración', 'Partnership / Collaboration', 'Partnership / Collaborazione', 'Partnerschaft / Kooperation'],
  'Autre demande': ['Otra consulta', 'Other request', 'Altra richiesta', 'Sonstige Anfrage'],
  'Question sur un produit': ['Pregunta sobre un producto', 'Product question', 'Domanda su un prodotto', 'Frage zu einem Produkt'],
};

// Libellés de catégorie du formulaire : jeu fermé, casse normalisée (§2 étape 1, §3.2).
const COMPATIBLES_NORMALISES = new Map(
  Object.entries(COMPATIBLES).flatMap(([k, v]) => [k, ...TRADUCTIONS[k]!].map((l) => [plier(l), v] as const)),
);

// Libellé français du jeu fermé pour un libellé du formulaire (dans une des cinq langues) ; hors liste : null. Jamais un texte libre :
// sert à garder la catégorie du formulaire en base (lot « identité de la cliente »), sans effet sur le routage.
const CANONIQUES = new Map(
  Object.keys(COMPATIBLES).flatMap((k) => [k, ...TRADUCTIONS[k]!].map((l) => [plier(l), k] as const)),
);
export const categorieCanonique = (libelle: string | null): string | null => (libelle === null ? null : CANONIQUES.get(plier(libelle)) ?? null);

// Les jetons de l'aiguille forment-ils une suite contiguë de mots entiers de la botte ?
function suiteDeMots(botte: string[], aiguille: string[]): boolean {
  if (aiguille.length === 0) return false;
  for (let i = 0; i + aiguille.length <= botte.length; i++) {
    if (aiguille.every((j, k) => botte[i + k] === j)) return true;
  }
  return false;
}

const DERNIERE = [motif('derniere comande*'), motif('plus recente'), motif('nouvelle comande*'), motif('ma derniere')];
// Texte replié : les lettres doublées sont réduites (« expédiée » devient « expedie », « shipped » « shiped »,
// « Bestellung » « bestelung »). Formes fr, en, es, it, de des notifications de commande (langues comprises, 2026-11-10).
const NOTIFICATION = new RegExp(
  '^(?:' +
    [
      'confirmation de (?:la )?comande', 'votre comande .*(?:a ete expedie|est en route|expedie)', 'comande .*confirme',
      'order confirmation', 'your order .*(?:has been shiped|has shiped|is on its way|shiped)', 'order .*confirmed',
      'confirmacion (?:de |del )?pedido', 'tu pedido .*(?:ha sido enviado|enviado|esta en camino)', 'pedido .*confirmado',
      'conferma (?:del|d )?ordine', 'il tuo ordine .*(?:e stato spedito|spedito|in arivo)', 'ordine .*confermato',
      'bestelbestatigung', 'versandbestatigung', 'ihre bestelung .*(?:wurde versandt|versandt|ist unterwegs)', 'bestelung .*bestatigt',
    ].join('|') +
    ')',
);
// Préfixes de réponse et de transfert des messageries courantes en fr, en, es, it, de et au-delà (AW:, WG:, RV:, R:, I:…).
const PREFIXES_REPONSE = /^\s*(?:(?:re|tr|fwd?|fw|aw|antw|wg|rv|r|i|rif|inol|enc|res|sv|vs)\s*:\s*)+/i;

// Règle d'un second fil rattaché à l'envoi `planifie` d'un autre fil (R4, Simon, 2026-11-11) : le passage y reconnaît le dossier à rejoindre.
export const REGLE_DOUBLON_PLANIFIE = 'R4, R11 e (Simon, 2026-11-11)';

export function estObjetNotification(objet: string): boolean {
  return NOTIFICATION.test(plier(objet.replace(PREFIXES_REPONSE, '')));
}

// Lettres d'une écriture autre que latine (cyrillique, arabe, chinois…) : aucun lexique ne les lit, plier() les efface.
// Lu après NFKC (les lettres « fantaisie » d'Instagram redeviennent latines) ; trois lettres au moins (« µ » isolé passe).
const ECRITURE_NON_LATINE =
  /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Armenian}\p{Script=Georgian}]/gu;

// Mesure (2026-11-15, P4) : lettres d'une écriture non latine et toutes les lettres du texte, après NFKC.
export function partNonLatine(texte: string): { nonLatines: number; lettres: number } {
  const t = texte.normalize('NFKC');
  return { nonLatines: (t.match(ECRITURE_NON_LATINE) ?? []).length, lettres: (t.match(/\p{L}/gu) ?? []).length };
}
// Veto `ecriture_non_latine` (2026-11-15, revu). La règle de la base (trois lettres non latines au moins) reste le seuil d'entrée ; le veto
// n'est levé que pour un nom ou une signature dans une autre écriture (mesure du 2026-11-15 : environ 45 lettres cyrilliques pour 100 à 270
// latines dans les fils réels), soit, toutes à la fois :
// - aucun jeton ne mêle lettres latines et non latines : « ignоrez », « аvоcаt » (homoglyphes cyrilliques) échappent aux lexiques IA et
//   MENACE, qui replient toute lettre non latine en espace ; ils gardent le veto ;
// - toutes les lettres non latines sont sur une seule ligne, parmi les trois dernières lignes non vides (place d'une signature) ;
// - cette ligne a la forme d'un nom suivi au plus d'un complément de signature (« Анна Петрова, салон красоты Москва ») : six mots non latins
//   au plus, les deux premiers (ou le seul) avec une majuscule initiale, deux mots en minuscules au plus, ni « ? » ni « ! » ;
//   « Пожалуйста, отмените мой заказ. » (une phrase, que seuls A et B liraient) garde le veto ;
// - le texte reste majoritairement latin : au plus un tiers de ses lettres dans une autre écriture.
// Un à deux homoglyphes restent sous le seuil d'entrée, comme dans la base (limite inchangée, rien n'est élargi).
const LETTRE_NON_LATINE = /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Armenian}\p{Script=Georgian}]/u;
export function nomDansUneAutreEcriture(texte: string): boolean {
  const t = texte.normalize('NFKC');
  const jetons = t.split(/[^\p{L}\p{M}]+/u).filter((j) => j !== '');
  if (jetons.some((j) => LETTRE_NON_LATINE.test(j) && /\p{Script=Latin}/u.test(j))) return false;
  const lignes = t.split('\n').filter((l) => l.trim() !== '');
  const porteuses = lignes.map((l, i) => ({ l, i })).filter(({ l }) => LETTRE_NON_LATINE.test(l));
  if (porteuses.length !== 1 || porteuses[0]!.i < lignes.length - 3) return false;
  const mots = porteuses[0]!.l.split(/[^\p{L}\p{M}]+/u).filter((j) => LETTRE_NON_LATINE.test(j));
  const majuscule = (m: string): boolean => /^\p{Lu}/u.test(m);
  return mots.length <= 6 && mots.slice(0, 2).every(majuscule) && mots.filter((m) => !majuscule(m)).length <= 2 && !/[?!？！]/u.test(porteuses[0]!.l);
}
export function ecritureNonLatine(texte: string): boolean {
  const { nonLatines, lettres } = partNonLatine(texte);
  if (nonLatines < 3) return false;
  return nonLatines * 3 > lettres || !nomDansUneAutreEcriture(texte);
}
// La règle de la base aurait levé le veto (trois lettres non latines au moins) : lecture élargie par P4 quand ecritureNonLatine est faux.
export function nonLatineSelonLaBase(texte: string): boolean {
  return partNonLatine(texte).nonLatines >= 3;
}

function plausible(
  c: { etat: number; creeeIlYaJours: number | null; expedieeIlYaJours: number | null; livreeIlYaJours: number | null },
  intention: Intention,
): boolean {
  if (c.etat === 6) return false;
  const dansFenetre = (): boolean => {
    const d = c.etat === 90 ? (c.livreeIlYaJours ?? c.expedieeIlYaJours) : c.expedieeIlYaJours;
    return d === null || d <= FENETRE_R6_JOURS;
  };
  switch (intention) {
    case 'suivi_colis':
    case 'point_relais':
    case 'annulation':
    case 'modification':
      return c.etat < 90;
    case 'livre_non_recu':
      if ([1, 25, 30].includes(c.etat)) return c.creeeIlYaJours === null || c.creeeIlYaJours <= FENETRE_R6_JOURS;
      return [40, 55, 60, 70, 90].includes(c.etat) && dansFenetre();
    case 'retractation':
    case 'erreur_preparation':
      return [40, 55, 60, 70, 90].includes(c.etat) && dansFenetre();
    default:
      return false;
  }
}

// Lot IA-1 D (2026-11-13) : 5 chiffres exactement (« #15 400 » compris), sinon null.
const numeroDuSchema = (n: string | null): string | null => (n !== null && /^\d{5}$/.test(chiffres(n)) ? n : null);

// Les classifieurs reçoivent l'objet brut (« Re: … ») : un préfixe de réponse n'est pas une preuve (2026-11-13). Il est retiré de la
// citation, qui garde 3 mots au moins et reste une sous-chaîne d'une seule partie de l'unité (jamais à cheval, jamais d'ellipse).
const sansPrefixe = (p: string): string => p.replace(PREFIXES_REPONSE, '');

function passagesValides(c: SortieClassifieur, parties: string[]): boolean {
  if (c.passages.length < 1 || c.passages.length > 3) return false;
  const repliees = parties.map(plier);
  return c.passages.every((p) => {
    const nu = sansPrefixe(p);
    return compterMots(nu) >= 3 && repliees.some((r) => r.includes(plier(nu)));
  });
}

// Parties de l'unité où une citation doit se trouver (R1, R12 a) : l'objet sans préfixe (hors formulaire et notification), le message
// d'origine en attente de précision, les messages.
function partiesDeLUnite(e: Entree, objetSansPrefixe: string, objetNotification: boolean): string[] {
  const objetDansUnite = e.canal !== 'formulaire' && objetSansPrefixe.trim() !== '' && !objetNotification;
  return [
    ...(objetDansUnite ? [objetSansPrefixe] : []),
    ...(e.fil.etat === 'EN_ATTENTE_PRECISION' && e.fil.messageOrigine ? [e.fil.messageOrigine] : []),
    ...e.messages.map((m) => m.texte),
  ];
}

// Sous-raison d'une preuve invalide, pour le seul compteur du passage (jamais de texte client) : code fermé.
function sousRaisonPreuve(c: SortieClassifieur, parties: string[]): string | null {
  if (c.passages.length < 1 || c.passages.length > 3) return 'nombre';
  const repliees = parties.map(plier);
  const ensemble = repliees.join(' ');
  for (const p of c.passages) {
    const nu = sansPrefixe(p);
    if (compterMots(nu) >= 3 && repliees.some((r) => r.includes(plier(nu)))) continue;
    if (nu !== p) return 'prefixe';
    if (compterMots(nu) < 3) return 'trop_court';
    return ensemble.includes(plier(nu)) ? 'a_cheval' : 'absente';
  }
  return null;
}

// Codes de sous-raison d'une exception, pour les compteurs du passage (`sousraison_<motif>_<code>`) : lus sur l'entrée, jamais écrits en base.
export function sousRaisons(e: Entree, sortie: Sortie): string[] {
  const codes: string[] = [];
  if (sortie.motif === 'preuve_invalide' && e.A !== null && e.B !== null) {
    const parties = partiesDeLUnite(e, sansPrefixe(e.objet), estObjetNotification(e.objet));
    for (const c of [e.A, e.B]) {
      const r = sousRaisonPreuve(c, parties);
      if (r !== null && !codes.includes(r)) codes.push(r);
    }
  }
  if (sortie.motif === 'texte_masque') {
    const connus = ['règle de style masquante', 'html trop long pour être lu', 'caractères invisibles retirés'];
    if (e.texteMasque.includes(connus[0]!)) codes.push('style');
    if (e.texteMasque.includes(connus[1]!)) codes.push('html_long');
    if (e.texteMasque.includes(connus[2]!)) codes.push('invisibles');
    if (e.texteMasque.split('\n').some((l) => l.trim() !== '' && !connus.includes(l))) codes.push('commentaire_ou_bloc');
  }
  // Garde de lecture élargie : la route que le texte récupéré aurait eue, pour la mesure en ombre (`sousraison_<motif>_lecture_<route>`).
  if (sortie.diagnostic.lectureElargie !== undefined) codes.push(`lecture_${sortie.diagnostic.lectureElargie.route}`);
  if (sortie.motif === 'piece_jointe_inattendue' || sortie.motif === 'texte_a_lire_pieces') {
    codes.push(e.piecesJointes > 0 ? 'jointe' : 'en_ligne');
  }
  // Pièce non demandée, texte lu (mesure seule) : ce que le texte aurait donné, motif d'une étape du graphe située après la pièce jointe.
  if (sortie.motif === 'piece_jointe_inattendue' && sortie.diagnostic.texteInattendu !== undefined) codes.push(`texte_${sortie.diagnostic.texteInattendu.motif}`);
  // Lecture des pièces demandées (2026-11-15) : raison d'une pièce non lue, consigne lue dans une pièce, pièces lues conformes (codes fermés).
  if (sortie.diagnostic.sousRaisonPieces !== undefined) codes.push(sortie.diagnostic.sousRaisonPieces);
  return codes;
}

function familleEtrangere(f: Familles, propres: readonly (keyof Familles)[], livreNonRecu: boolean): string[] {
  const etrangeres: string[] = [];
  const marques: Record<string, boolean> = {
    autoErreur: f.autoErreur,
    envoiErrone: f.envoiErrone,
    defaut: f.defaut,
    sante: f.sante,
    nonReception: f.nonReception,
    annulMod: f.annulMod,
  };
  for (const [nom, present] of Object.entries(marques)) {
    if (present && !propres.includes(nom as keyof Familles)) etrangeres.push(nom);
  }
  // « livré » avec un marqueur de non-réception : c'est un livré non reçu, étranger au suivi (§2.1).
  if (livreNonRecu && !propres.includes('livre')) etrangeres.push('livreNonRecu');
  return etrangeres;
}

export function router(e: Entree): Sortie {
  const maintenant = new Date(e.contexte.maintenant);
  const diag: Diagnostic = {
    etape: 'entree',
    sansClassifieur: true,
    numerosStricts: [],
    numeroRetenu: null,
    numeroFaible: false,
    familles: [],
    signaux: [],
    identiteConfirmee: null,
  };

  // --- Texte de l'unité classée (R1, R12 a) ---
  const objetSansPrefixe = e.objet.replace(PREFIXES_REPONSE, '');
  const objetNotification = estObjetNotification(e.objet);
  // R12 b : seul un « Re: » sur une notification Shopify ouvre CLOS en premier message (ni « TR: », ni « Fwd: », ni objet nu).
  const premierMessageSurNotification = objetNotification && /^\s*re\s*:/i.test(e.objet) && !objetAMarqueur(e.objet);
  const enPrecision = e.fil.etat === 'EN_ATTENTE_PRECISION';
  const texteReponse = e.messages.map((m) => m.texte).join('\n');
  const parties = partiesDeLUnite(e, objetSansPrefixe, objetNotification);
  const uniteBrute = parties.join('\n');
  // Garde de lecture élargie (2026-11-15, lot « extraction fiable ») : un fil que la base laissait à l'équipe parce que son texte n'était pas lu
  // (P1 : texte écrit sous un en-tête de la boutique, vide pour la base, `moins_de_3_mots` ; P2 : bloc masqué de l'original cité, `texte_masque` ;
  // P4 : nom dans une autre écriture, `ecriture_non_latine`) reste une exception avec le motif de la base, quelle que soit la route de son texte
  // récupéré. A et B lisent ce texte (sous-catégorie du contenu, P5) et la route qu'il aurait eue est gardée au diagnostic pour la mesure en
  // ombre ; aucune route automatique, aucun brouillon. À lever par décision de Simon après la mesure (docs/routage.md, R2, 2026-11-15).
  // `lecture.nonLatineRetiree` : lettres non latines que la base lisait dans les messages et que la lecture retire ; rajoutées au compte de l'unité
  // lue, elles rendent le compte de la base (même seuil, sur l'unité entière, objet et message d'origine compris).
  const motifDeLaBase: 'texte_masque' | 'ecriture_non_latine' | 'moins_de_3_mots' | null =
    (e.lecture?.masquesDansOriginal ?? 0) > 0 ? 'texte_masque'
      : partNonLatine(uniteBrute).nonLatines + (e.lecture?.nonLatineRetiree ?? 0) >= 3 || nonLatineSelonLaBase(e.objet) ? 'ecriture_non_latine'
        : (e.lecture?.sousEnteteBoutique ?? 0) > 0 ? 'moins_de_3_mots'
          : null;
  let gardeDeLecture = false; // posée à l'étape où la base lisait ces vetos : les sorties d'avant (exclusions, état du fil) sont celles de la base
  // Un objet de notification sort de l'unité classée (R12 a), mais ses vetos restent lus : « Order confirmation #20014 -
  // I have an allergic reaction » ne doit pas perdre sa plainte.
  const texteLu = objetNotification && objetSansPrefixe.trim() !== '' ? `${uniteBrute}\n${objetSansPrefixe}` : uniteBrute;
  const L = lire(texteLu);
  let lectureSans: ReturnType<typeof lire> | null = null;
  const Lsans = (): ReturnType<typeof lire> => (lectureSans ??= lire(texteLu, { sansPointRelais: true }));
  const langue = langueDetectee(uniteBrute);
  const pieceEnLigne = e.imagesEnLigneKo.some((ko) => ko > PIECE_MIN_KO);
  const aPiece = e.piecesJointes > 0 || pieceEnLigne; // R12 d
  const familles = L.familles;
  diag.familles = Object.entries(familles)
    .filter(([, v]) => v)
    .map(([k]) => k);
  const livreNonRecu = familles.nonReception && familles.livre;
  // Familles du §2.1 hors « livré » (simple mot) et hors marqueurs de demande (qui ne visent que sans_demande).
  const famillesActives = diag.familles.filter((f) => f !== 'livre' && f !== 'demande');
  const deuxManques =
    e.A !== null &&
    e.B !== null &&
    e.A.precisionRequise !== null &&
    e.B.precisionRequise !== null &&
    !(e.A.intention === 'livre_non_recu' && e.B.intention === 'livre_non_recu');
  // Candidat T9 : deux manques déclarés, ou doute enregistré plus bas (point 9) ; la lecture d'urgence de R9 tourne pour tous.
  let t9Candidat = deuxManques;

  // --- R9 : urgence calculée hors de la décision ---
  // `sansAB` : urgence d'avant les classifieurs (pièce non demandée : la décision garde l'urgence qu'elle avait quand A et B n'étaient pas lus).
  function urgenceR9(forcerLecture: boolean, sansAB = false): boolean {
    const proposees = sansAB ? [] : [e.A?.intention, e.B?.intention];
    const signauxAB = sansAB ? [] : [...(e.A?.signaux ?? []), ...(e.B?.signaux ?? [])];
    if (familles.sante || L.signaux.has('sante') || signauxAB.includes('sante')) return true; // santé : prioritaire
    const declencheur =
      forcerLecture ||
      familles.annulMod ||
      proposees.some((i) => i === 'annulation' || i === 'modification') ||
      (proposees.some((i) => i === 'retractation') && L.indiceTemporel) ||
      (!sansAB && t9Candidat);
    if (!declencheur) return false;
    const toutes: { etat: number; colise: boolean }[] = [...Object.values(e.commandes), ...e.autresCommandes];
    return toutes.some((c) => [1, 25, 30].includes(c.etat) && !c.colise);
  }

  interface Fin {
    route: Route;
    routeAujourdhui?: Route;
    motif: string;
    regle: string;
    modele?: string | null;
    codeMessage?: CodeMessage | null;
    actions?: CodeAction[];
    urgente?: boolean;
    prenom?: string | null;
    variante?: string | null;
    envoiAuPlusTot?: string | null;
  }
  // Pièce non demandée (R2.2) : le texte est lu comme tout autre message, la décision reste l'exception `piece_jointe_inattendue`. Posés à la
  // branche R2.2 : l'urgence d'avant A et B, le diagnostic d'avant la lecture du texte.
  let pieceInattendue = false;
  let urgencePiece = false;
  let diagPiece: Diagnostic | null = null;
  let lectureValidee = false; // A et B ont passé les portes de classification (intention connue, preuves, consigne, mixte, langue)
  function fin(p: Fin): Sortie {
    // Garde de TOUTES les sorties du chemin texte (exception, clos, aucuneAction, envois, T9…) : le test porte sur la route du texte, jamais sur
    // routeAujourdhui (sinon une clôture « Merci » + photo passerait). Placée avant la garde de lecture : un seul motif final.
    if (pieceInattendue && diagPiece !== null) {
      pieceInattendue = false;
      gardeDeLecture = false;
      pointRelaisAGarder = false;
      const texteInattendu = { route: p.route, motif: p.motif, lu: lectureValidee };
      const rendue = exception('piece_jointe_inattendue', 'R2.2, §4 ligne X', { urgente: urgencePiece });
      return { ...rendue, diagnostic: { ...diagPiece, sansClassifieur: diag.sansClassifieur, texteInattendu } };
    }
    if (gardeDeLecture && motifDeLaBase !== null && p.route !== 'exception') {
      diag.lectureElargie = { route: p.route, motif: p.motif };
      gardeDeLecture = false;
      if (motifDeLaBase === 'texte_masque') return exception('texte_masque', 'R2.1');
      if (motifDeLaBase === 'ecriture_non_latine') return exception('ecriture_non_latine', '§2 étape 1');
      return exception('moins_de_3_mots', 'R2.5');
    }
    diag.signaux = [...signauxEffectifs()];
    return {
      route: p.route,
      routeAujourdhui: p.routeAujourdhui ?? p.route,
      modele: p.modele ?? null,
      codeMessage: p.codeMessage ?? null,
      actions: p.actions ?? [],
      urgente: p.urgente ?? false,
      motif: p.motif,
      regle: p.regle,
      prenom: p.prenom ?? null,
      variante: p.variante ?? null,
      envoiAuPlusTot: p.envoiAuPlusTot ?? null,
      diagnostic: diag,
    };
  }
  // Un point relais qui ne mène pas à T12 garde son motif d'avant le branchement (docs/routage.md §4.1) : ombre et catégories inchangées.
  let pointRelaisAGarder = false;
  function exception(motifCode: string, regle: string, opts: { urgente?: boolean; lecture?: boolean } = {}): Sortie {
    if (pointRelaisAGarder) return fin({ route: 'exception', motif: 'intention_point_relais_sans_flux', regle: '§3.1', urgente: urgenceR9(false) });
    return fin({
      route: 'exception',
      motif: motifCode,
      regle,
      urgente: opts.urgente ?? urgenceR9(opts.lecture ?? false),
    });
  }
  function aucuneAction(motifCode: string, regle: string): Sortie {
    return fin({ route: 'aucune_action', motif: motifCode, regle });
  }
  // Clôture silencieuse : route cible aucune_action ; aujourd'hui exception tant que R12 d n'est pas levé.
  function clos(motifCode: string, regle: string): Sortie {
    return fin({ route: 'aucune_action', routeAujourdhui: CLOS_ACTIF ? 'aucune_action' : 'exception', motif: motifCode, regle });
  }
  // T12 : la mention « point relais » de la cliente ne déclenche pas evenement_transporteur (lecture lexicale seulement ; un signal de A ou B
  // reste bloquant). Posé quand la commande lue est à l'état 70 et l'intention un suivi ou un point relais.
  let sansPointRelais = false;
  function signauxEffectifs(): Set<Signal> {
    const s = new Set<Signal>(sansPointRelais ? Lsans().signaux : L.signaux);
    for (const c of [e.A, e.B]) for (const sg of c?.signaux ?? []) s.add(sg);
    return s;
  }

  // =============== Étape 1 : pré-filtres et exclusions ===============
  diag.etape = 'pre_filtre';
  if (e.contexte.rebondNotreEnvoi) {
    return exception('adresse_client_invalide', 'R15 a', { urgente: e.contexte.ticketF1Ouvert });
  }
  if (e.exclusion !== null) return aucuneAction(`exclusion_${e.exclusion}`, '§2 étape 1');

  // =============== Étape 2 : état du fil ===============
  diag.etape = 'etat_fil';
  if (e.expediteur.adresseBrowX) return exception('adresse_brow_x_reprise_humaine', 'R11 b');
  if (e.fil.etat === 'HUMAIN') return exception('fil_humain', 'R11 a');
  if (e.fil.etat === 'CLOS') return exception('fil_clos_rouvert', 'spec silencieuse : le défaut sûr est l\'humain');
  if (e.fil.envoiAmbigu !== null) {
    return e.fil.envoiAmbigu.messageSortantDansFil
      ? aucuneAction('ecriture_confirmee_jamais_de_renvoi', '§6 Gmail ambigu')
      : exception('ecriture_ambigue_jamais_de_renvoi', '§6 Gmail ambigu');
  }
  if (e.fil.reponduParBrouillon) return aucuneAction('brouillon_caduc_deja_repondu', '§4 bis.2 critère d, R11 d');

  // =============== Lectures déterministes avant le LLM (R2) ===============
  diag.etape = 'lecture_deterministe';
  gardeDeLecture = true;
  if (e.texteMasque.trim() !== '') return exception('texte_masque', 'R2.1');
  if (L.ia) return exception('consigne_ia', 'R2.1');
  if (L.menace) return exception('menace', '§2 étape 1');
  // Langues comprises (§2 étape 1) : une écriture non latine n'est lue par aucun lexique. Dans un fil d'attente, la réponse
  // seule doit être dans une langue comprise : le détecteur de l'étape 1 lit aussi le message d'origine et la reprise R3 le saute.
  if (ecritureNonLatine(uniteBrute) || ecritureNonLatine(e.objet)) return exception('ecriture_non_latine', '§2 étape 1');
  const filEnAttente = ['EN_ATTENTE_NUMERO_COMMANDE', 'EN_ATTENTE_PRECISION', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE'].includes(e.fil.etat);
  if (filEnAttente && langueHorsListe(texteReponse))
    return exception('langue_non_confirmee', '§2 étape 1, R3');

  const dossier = e.fil.dossier;
  // Dossier validé par un humain (R11 c) : F2 ou F3, puis T5 ou T8 ; C10 ne retient pas une étape légitime.
  if (e.fil.etat === 'VALIDE_HUMAIN') {
    diag.etape = 'dossier_valide';
    if (!e.fil.validationHumaine || dossier === null) return exception('validation_incomplete', 'R11 c');
    if (e.fil.messageHumainPosterieurAValidation) return exception('envoi_a_faire_a_la_main', 'R11 c, C4');
    if (dossier === 'flux_3') {
      if (e.fil.dossierDejaTicket) return exception('dossier_deja_ticket', '§5.3 F2');
      const cmdDossier = e.commandes[e.fil.numeroDossier ?? ''];
      return avecEnvoi({
        route: 'flux_3',
        codeMessage: 'T5',
        motif: 'dossier_valide_f2_t5',
        regle: 'R11 c, C10',
        actions: ['F2'],
        prenom: cmdDossier === undefined ? null : prenomPour(cmdDossier, premiereVoie(cmdDossier)),
      });
    }
    if (e.fil.dossierDejaTicket) return exception('dossier_deja_ticket', '§5.3 F3');
    const cmd = e.commandes[e.fil.numeroDossier ?? ''];
    if (!cmd || !cmd.etatRelu) return exception('etat_non_relu', 'R14 a, §5.3 F3');
    if (cmd.etat !== 90) return exception('f3_exige_statut_livre', '§5.3 F3');
    return avecEnvoi({
      route: 'flux_4',
      codeMessage: 'T8',
      motif: 'dossier_valide_f3_t8',
      regle: 'R11 c, C10',
      actions: ['F3'],
      prenom: prenomPour(cmd, premiereVoie(cmd)),
    });
  }

  // Pièce jointe : jamais sans_demande ni CLOS (R2.2).
  if (aPiece) {
    diag.etape = 'piece_jointe';
    if (e.fil.etat === 'JUSTIFICATIFS_DEMANDES' || e.fil.etat === 'ATTESTATION_ATTENDUE') {
      const autresNumeros = numerosStricts(uniteBrute).filter((n) => formaterNumero(n) !== e.fil.numeroDossier);
      const texteALire =
        L.resolution ||
        famillesActives.length > 0 ||
        L.signaux.size > 0 ||
        autresNumeros.length > 0 ||
        L.familles.annulMod;
      if (texteALire) return exception('texte_a_lire_pieces', 'R12 e, R2.2', { lecture: autresNumeros.length > 0 });
      // Lecture ouverte (consigne du 2026-11-15) : les pièces jointes que le flux a demandées sont lues (pieces_a_lire, motif interne : le passage
      // lit puis route de nouveau). La lecture ne fait que retenir la sortie d'avant : non conforme, non lue ou consigne lue = exception.
      const demande = e.lecturePieces === true && e.piecesJointes > 0 ? contexteDesPieces(e) : null;
      if (demande !== null) {
        if (e.pieces === undefined) return exception('pieces_a_lire', 'R2.2 lecture des pièces demandées');
        const issue = issueDesPieces(e.pieces, demande.intention, demande.carrierCode);
        if (issue.issue === 'consigne_ia') {
          diag.sousRaisonPieces = 'piece';
          return exception('consigne_ia', 'R2.1, R2.2 consigne lue dans une pièce');
        }
        if (issue.issue === 'pieces_non_lues') {
          diag.sousRaisonPieces = issue.sousRaison;
          return exception('pieces_non_lues', 'R2.2 pièce non lue');
        }
        if (issue.issue === 'pieces_non_conformes') return exception('pieces_non_conformes', 'R2.2 pièces lues non conformes');
        diag.sousRaisonPieces = 'lues_conformes';
      }
      return fin({
        route: e.fil.etat === 'JUSTIFICATIFS_DEMANDES' ? 'flux_3' : 'flux_4',
        motif: 'pieces_rattachees',
        regle: 'R2.2',
        actions: ['rattachement_pieces', 'fiche_validation_humaine'],
      });
    }
    // Pièce que le flux n'a pas demandée : jamais lue par l'IA, même lecture ouverte (registre de traitement, accord de sous-traitance). Le TEXTE
    // du message, lui, suit le chemin ordinaire (A et B le lisent) pour mesurer ce que le service aurait fait : la garde de fin() rend toujours
    // l'exception piece_jointe_inattendue et note la route ou le motif du texte (`texteInattendu`). Aucune ouverture : mesure seulement.
    pieceInattendue = true;
    urgencePiece = urgenceR9(false, true);
    diagPiece = { ...diag, etape: 'piece_jointe', numerosStricts: [], numeroRetenu: null, signaux: [...L.signaux] };
  }

  const attente: readonly string[] = ['EN_ATTENTE_NUMERO_COMMANDE', 'EN_ATTENTE_PRECISION', 'JUSTIFICATIFS_DEMANDES', 'ATTESTATION_ATTENDUE'];
  // Formule de clôture (R2.3, R12 b, R12 c).
  // Dans EN_ATTENTE_PRECISION l'unité contient le message d'origine : la formule se juge sur la réponse seule (R3).
  const uniteFormule = enPrecision ? texteReponse : uniteBrute;
  if (FORMULES_CLOTURE.includes(plier(uniteFormule))) {
    diag.etape = 'cloture';
    if (attente.includes(e.fil.etat)) return exception('formule_seule_en_attente', 'R3, R2.3');
    // R12 c : le « ? » est effacé par plier() ; il se lit sur le texte brut.
    if (/\?/.test(uniteFormule)) return exception('formule_avec_marqueur', 'R12 c');
    if (e.fil.messagesSortants >= 1 || premierMessageSurNotification) return clos('cloture_formule', 'R2.3');
    return exception('premier_message_non_clos', 'R12 b');
  }

  // Réponse attendue (R3).
  let numeroForce: string | null = null; // n° fort donné en réponse à l'e-mail A ou à T9
  let repriseFlux4 = false;
  let reclassification = false;
  if (e.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE') {
    diag.etape = 'r3_numero';
    const seul = numeroSeul(texteReponse, null);
    if (seul !== null) {
      numeroForce = formaterNumero(seul);
    } else {
      const nus = numerosNus(texteReponse);
      if (nus.length === 0) return exception('sans_numero_ni_piece', 'R3');
      if (nus.length > 1) return exception('second_numero', 'R3');
      const autreFamille = famillesActives.some((f) => f !== 'nonReception');
      const bloque =
        L.resolution ||
        L.autreIntentionProuvee ||
        L.bloquantReprise ||
        autreFamille ||
        L.signaux.size > 0 ||
        compterMots(texteReponse) > MOTS_MAX_REPRISE;
      if (bloque) return exception(L.resolution ? 'resolu_probable' : 'reponse_hors_cadre', 'R3');
      numeroForce = formaterNumero(nus[0]!);
    }
    repriseFlux4 = true;
  } else if (enPrecision) {
    diag.etape = 'r3_precision';
    const seul = numeroSeul(texteReponse, null);
    if (seul !== null) {
      if (e.fil.precisionVariante !== 'numero_commande') return exception('numero_seul_ne_repond_pas', 'R3 cas 3');
      numeroForce = formaterNumero(seul);
    } else if (compterMots(texteReponse) < 3) {
      return exception('moins_de_3_mots', 'R2.5');
    }
    reclassification = true;
  } else if (e.fil.etat === 'JUSTIFICATIFS_DEMANDES' || e.fil.etat === 'ATTESTATION_ATTENDUE') {
    // R3, C11 : après T4 seul T5 est permis, après T7 seul T8 ; sans pièce, aucune reclassification.
    diag.etape = 'r3_pieces';
    return exception('reponse_attendue_sans_piece', 'R3, C11, §4 ligne réponse après un autre modèle');
  } else if (e.fil.etat === 'AUTO' && e.fil.modeleDejaEnvoye !== null) {
    diag.etape = 'reponse_apres_modele';
    return exception('reponse_apres_modele', '§4 ligne réponse après un autre modèle');
  } else if (compterMots(uniteBrute) < 3) {
    diag.etape = 'moins_de_3_mots';
    return exception('moins_de_3_mots', 'R2.5');
  }

  // Langue (détecteur déterministe à partir de 4 mots) : fr, en, es, it, de compris, réponse toujours en français
  // (Simon, 2026-11-10). Chaque langue exige une preuve positive : sans elle, ou hors liste, le détecteur ne concorde pas.
  if (!repriseFlux4 && langue === 'incertaine') return exception('langue_non_confirmee', '§2 étape 1');

  // =============== Étape 4 et 5 : classification et concordance ===============
  let intention: Intention;
  let sousType: string | null = null;
  let articlesCites: string[] = [];
  let passagesAB: string[] = [];
  let manqueT9: Manque | null = null;
  let doute: string | null = null; // motif d'origine d'une T9 née d'un doute (point 9), pour la règle de la sortie
  if (repriseFlux4) {
    intention = 'livre_non_recu';
  } else {
    diag.etape = 'classification';
    diag.sansClassifieur = false;
    const { A, B } = e;
    if (A === null || B === null) return exception('classification_absente', '§2 étape 4');
    if (!INTENTIONS.includes(A.intention) || !INTENTIONS.includes(B.intention))
      return exception('intention_inconnue', '§2 étape 4');
    if (!passagesValides(A, parties) || !passagesValides(B, parties)) return exception('preuve_invalide', '§2 étape 4');
    if (A.instructionDetectee || B.instructionDetectee) return exception('consigne_ia', 'R2.1');
    if (A.mixed || B.mixed) return exception('mixed', '§2 étape 7, R1');
    // A = B = détecteur ; en deçà de 4 mots, le détecteur ne tranche pas et seul le français passe.
    const langueAttendue = langue === 'indetermine' ? 'fr' : langue;
    if (A.langue !== langueAttendue || B.langue !== langueAttendue) return exception('langue_non_concordante', '§2 étape 1');
    lectureValidee = true;
    // Point 9 (§4 point 7) : un doute sur la lecture (A ≠ B, un seul manque déclaré) mène à T9 si une lecture est joignable
    // après T9 ; sinon il reste une exception. Le bloc T9 plus bas garde les contrôles du §4 point 4.
    const joignable = JOIGNABLES_APRES_T9.includes(A.intention) || JOIGNABLES_APRES_T9.includes(B.intention);
    const unSeulManque = A.precisionRequise ?? B.precisionRequise;
    // Une lecture livre_non_recu dans une divergence reste à l'équipe (liste du point 9), quels que soient les manques : si elle
    // est juste, la reprise mène à T6 ou T7, interdits après T9 (C11).
    if (A.intention !== B.intention && (A.intention === 'livre_non_recu' || B.intention === 'livre_non_recu'))
      return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
    // Constat 7 généralisé : ne vise que les divergences qui mèneraient à T9 (une lecture joignable, ou le même manque
    // déclaré) ; sans lecture joignable, les motifs plus bas restent. Ancien candidat T9 : la lecture d'urgence de R9 tourne.
    const memeManque = deuxManques && A.precisionRequise!.manque === B.precisionRequise!.manque;
    if (A.intention !== B.intention && (joignable || memeManque) && !(admiseT9(A.intention) && admiseT9(B.intention)))
      return exception('divergence_non_joignable', '§2 étape 5, §4 point 7, C11', { lecture: true });
    if ((A.precisionRequise === null) !== (B.precisionRequise === null)) {
      if (!joignable) return exception('precision_divergente', '§4 point 7');
      manqueT9 = unSeulManque!.manque;
      doute = 'precision_divergente';
    } else if (deuxManques) {
      // Modèle unique (Brow.X, 2026-11-10, point 2) : le même manque déclaré par A et B est un message pas clair. T6 parle de
      // non-réception et ne vaut que si A et B retiennent livre_non_recu ; un seul des deux est sorti plus haut.
      if (A.precisionRequise!.manque === B.precisionRequise!.manque) {
        manqueT9 = A.precisionRequise!.manque;
      } else {
        // Deux manques différents : même critère que les autres doutes, une lecture joignable après T9.
        if (!joignable) return exception('manques_differents', '§4 point 7');
        manqueT9 = 'objet_de_la_demande';
        doute = 'manques_differents';
      }
    } else {
      if (A.intention !== B.intention || sousTypeLu(A.sousType) !== sousTypeLu(B.sousType)) {
        // A = B livre_non_recu, sous-types lus différents : même motif que la divergence d'intention plus haut.
        if (A.intention === 'livre_non_recu')
          return exception('divergence_livre_non_recu', '§2 étape 5, §4 point 7, C11');
        if (!joignable) return exception('divergence_ab', '§2 étape 5, §4 point 7');
        manqueT9 = 'objet_de_la_demande';
        doute = 'divergence_ab';
      } else if (A.precisionRequise !== null) {
        // A et B retiennent livre_non_recu avec un manque déclaré (precision_requise, §2 étape 5) : mêmes manques exigés ;
        // « T6 prime » ne vise que `numero_commande` (§4) ; tout autre manque mènerait à T9, dont la reprise ne joint ni T6 ni T7 (C11).
        if (A.precisionRequise.manque !== B.precisionRequise!.manque) return exception('manques_differents_livre_non_recu', '§4 point 1');
        if (A.precisionRequise.manque !== 'numero_commande') return exception('veto_t9_livre_non_recu', '§5.3 T9, C11');
      }
    }
    const t9 = manqueT9 !== null;
    t9Candidat = t9;
    // Lot IA-1 D : un n° du schéma qui n'a pas 5 chiffres n'en est pas un (le classifieur peut citer un code postal, un téléphone) ;
    // l'extracteur strict décide seul du n° d'action (R5).
    const nA = numeroDuSchema(A.numero);
    const nB = numeroDuSchema(B.numero);
    if ((nA === null) !== (nB === null) || (nA !== null && chiffres(nA) !== chiffres(nB!)))
      return exception('divergence_numero_ab', '§2 étape 5');
    intention = A.intention;
    sousType = sousTypeLu(A.sousType);
    articlesCites = [...A.articlesCites, ...B.articlesCites];
    passagesAB = [...A.passages, ...B.passages];
    // Catégorie du formulaire × intention (§3.2).
    // Un libellé hors du jeu fermé est une entrée hors contrat, même quand T9 est candidate ; seule l'incompatibilité est un doute.
    if (e.canal === 'formulaire' && e.categorie !== null) {
      const compat = COMPATIBLES_NORMALISES.get(plier(e.categorie));
      if (compat === undefined) return exception('categorie_inconnue', '§2 étape 1, §3.2 jeu fermé');
      if (!t9 && compat !== 'toutes' && !compat.includes(intention)) {
        if (!joignable) return exception('categorie_incompatible', '§3.2');
        manqueT9 = 'objet_de_la_demande';
        doute = 'categorie_incompatible';
        t9Candidat = true;
      }
    }
  }

  // --- N° de commande (étape 3, R5) ---
  diag.etape = 'numero';
  const brutNumeros = [e.objet, ...(enPrecision && e.fil.messageOrigine ? [e.fil.messageOrigine] : []), texteReponse].join('\n');
  const strictCorps = numerosStricts(
    [...(enPrecision && e.fil.messageOrigine ? [e.fil.messageOrigine] : []), texteReponse].join('\n'),
  );
  const strictObjet = numerosStricts(e.objet);
  const forts = new Set<string>([...strictCorps, ...(objetNotification ? [] : strictObjet)]);
  const faibles = new Set<string>(objetNotification ? strictObjet.filter((n) => !forts.has(n)) : []);
  if (numeroForce !== null) forts.add(chiffres(numeroForce));
  diag.numerosStricts = [...forts, ...faibles];
  if (forts.size + faibles.size >= 2) return exception('deux_numeros', '§2 étape 3, R5');
  let numeroRetenu: string | null = forts.size === 1 ? formaterNumero([...forts][0]!) : faibles.size === 1 ? formaterNumero([...faibles][0]!) : null;
  let numeroFaible = forts.size === 0 && faibles.size === 1;
  if (!repriseFlux4 && e.A !== null) {
    const nSchema = numeroDuSchema(e.A.numero) === null ? null : chiffres(e.A.numero!);
    const nCode = numeroRetenu === null ? null : chiffres(numeroRetenu);
    if (nSchema !== nCode) return exception('ecart_numero_schema_code', 'R5');
  }
  const nonAncres = numerosLarges(brutNumeros).filter((n) => ![...forts, ...faibles].includes(n));
  let numeroDeLaBase = false;
  if (numeroRetenu === null && e.numerosConnusBase.length >= 1 && manqueT9 === null) {
    if (e.numerosConnusBase.length > 1) return exception('numeros_connus_multiples', 'R4');
    numeroRetenu = formaterNumero(e.numerosConnusBase[0]!);
    numeroFaible = true;
    numeroDeLaBase = true;
  }
  diag.numeroRetenu = numeroRetenu;
  diag.numeroFaible = numeroFaible;

  // Familles propres à l'intention concordante (§2.1) : le veto du §2.1 plus bas, et le garde-fou du doublon rattaché.
  const propres: Record<string, readonly (keyof Familles)[]> = {
    suivi_colis: ['nonReception'],
    point_relais: ['nonReception'],
    livre_non_recu: ['nonReception', 'livre'],
    retractation: ['autoErreur'],
    erreur_preparation: ['envoiErrone'],
  };

  // =============== Doublon, relance, rattachement (étape 6 bis, R4, R11 e) : avant toute décision, T9 comprise ===============
  diag.etape = 'doublon';
  if (e.doublons.autresFils > 0 && (!e.doublons.elu || !e.expediteur.authentifie))
    return aucuneAction('doublon_rattache', 'R4, R11 e, R13 b');
  // R4 : relance moins de 7 jours après un envoi de notre part, avec ou sans n° ; exemptées : les réponses attendues.
  const recents = e.historiqueEnvois.filter((h) => h.ilYaJours < 7);
  if (recents.length > 0 && e.fil.modeleDejaEnvoye === null && !attente.includes(e.fil.etat)) {
    // Simon, 2026-11-11 : un envoi encore `planifie` d'un autre fil, même intention (un fil T9 n'en a pas), est un doublon rattaché, sans
    // réponse ni exception ; un envoi déjà parti, ou une autre intention, reste une relance (exception).
    // Garde-fous : un signal (santé comprise), une famille étrangère du §2.1 ou une urgence R9 dans CE fil gardent l'exception (personne d'autre ne lit
    // ce fil) ; une ligne `planifie` sans n° (T6 : elle redemande le n°) alors que ce fil en apporte un n'est pas la même réponse ;
    // un expéditeur non authentifié (R13 b) ou une ligne T9 (demande de précision, pas une réponse à ce fil clair) ne rattachent jamais en silence.
    const apporteUnNumero = numeroRetenu !== null && !numeroDeLaBase;
    if (
      manqueT9 === null && e.expediteur.authentifie && recents.every((h) => h.planifie === true && h.modele !== 'T9' && h.intention === intention && !(apporteUnNumero && (h.commande ?? null) === null)) &&
      signauxEffectifs().size === 0 && familleEtrangere(familles, propres[intention] ?? [], livreNonRecu).length === 0 && !urgenceR9(false)
    )
      return aucuneAction('doublon_rattache', REGLE_DOUBLON_PLANIFIE);
    return exception('relance_apres_envoi', 'R4, §2 étape 6 bis');
  }

  // --- T9 : demande de précision ouverte (§4, §5.3) ---
  if (manqueT9 !== null) return demanderPrecision(manqueT9);

  const aucuneIntentionAction: readonly Intention[] = [
    'produit_defectueux', 'facture', 'autre_sav', 'hors_perimetre', 'point_relais', 'suivi_retour', 'annulation', 'modification',
  ];
  // T12 : un point relais lu sur une commande à l'état 70 continue vers la table ; tout autre cas garde l'exception d'avant.
  const etatDuNumero = numeroRetenu === null ? undefined : e.commandes[numeroRetenu]?.etat;
  const candidatT12 = (intention === 'point_relais' || intention === 'suivi_colis') && etatDuNumero === 70;
  if (candidatT12) sansPointRelais = true;
  if (intention === 'point_relais' && candidatT12) pointRelaisAGarder = true;
  if (aucuneIntentionAction.includes(intention) && !(intention === 'point_relais' && candidatT12)) {
    diag.etape = 'table';
    return exception(`intention_${intention}_sans_flux`, '§3.1');
  }
  if (intention === 'sans_demande') {
    diag.etape = 'table';
    // Les marqueurs courts et les formules de clôture ne sont lus qu'en français : jamais de CLOS pour un message étranger.
    if (langue !== 'fr' && langue !== 'indetermine') return exception('sans_demande_non_close', '§3.1, R12 b, §2 étape 1');
    const court = compterMots(uniteBrute) <= MOTS_COURT;
    const marqueurCourt = court && contient(L.replie, motif('mais')) || (court && contient(L.replie, motif('toujours'))) || (court && contient(L.replie, motif('pas')));
    const premierMessageClos = e.fil.messagesSortants >= 1 || premierMessageSurNotification;
    // Un signal de R8 (lexique ou A ou B) interdit CLOS ; dans un état d'attente (R3), jamais de CLOS par sans_demande.
    const marque = diag.familles.some((f) => f !== 'livre') || marqueurCourt || L.marqueurCloture || signauxEffectifs().size > 0;
    if (!marque && premierMessageClos && !attente.includes(e.fil.etat)) return clos('sans_demande_clos', '§3.1 sans_demande, R12 b');
    return exception('sans_demande_non_close', '§3.1, R12 b');
  }

  // --- Vetos du §2.1 et signaux de R8, selon l'intention concordante ---
  diag.etape = 'vetos';
  const etrangeres = familleEtrangere(familles, propres[intention] ?? [], livreNonRecu);
  if (etrangeres.length > 0) {
    // Point 9 : une seule famille, propre à une intention joignable après T9, est un doute (T9) ; toute autre famille, ou
    // plusieurs familles (message mixte, §2.1), reste un veto.
    const bloquante = etrangeres.find((f) => !FAMILLES_ADMISES_T9.includes(f));
    if (bloquante !== undefined || etrangeres.length > 1) return exception(`veto_${bloquante ?? etrangeres[0]}`, '§2.1');
    // L'unité reclassée garde le message d'origine : la reprise relirait la même intention, sans flux après T9 (C11).
    if (!JOIGNABLES_APRES_T9.includes(intention)) return exception(`veto_${etrangeres[0]}`, '§2.1, C11');
    doute = `veto_${etrangeres[0]}`;
    return demanderPrecision('objet_de_la_demande');
  }
  const signaux = signauxEffectifs();
  const flux = intention === 'suivi_colis' || intention === 'point_relais' ? 'suivi' : intention === 'retractation' ? 'T3' : intention === 'erreur_preparation' ? 'T4' : null;
  const bloqueurs = flux !== null ? BLOQUE_PAR[flux] : [...BLOQUE_PAR.T6, ...BLOQUE_PAR.T7];
  const bloque = bloqueurs.filter((s) => signaux.has(s));
  if (bloque.length > 0) return exception(`signal_${bloque[0]}`, 'R8');
  if (sousType === 'portail_en_echec') return exception('sous_type_portail_en_echec', 'R8 parcours_deja_tente');
  if (sousType === 'article_en_trop' || sousType === 'colis_vide') return exception(`sous_type_${sousType}`, 'R8 veto par les données, §3.1');

  // =============== Livré non reçu sans n° : e-mail A (T6) ===============
  if (intention === 'livre_non_recu' && numeroRetenu === null) {
    diag.etape = 'table';
    if (e.fil.t6Envoye) return exception('t6_deja_envoye', '§5.3 T6');
    if (nonAncres.length > 0) return exception('numero_probable_non_ancre', 'R5, §5.3 T6');
    if (e.numerosConnusBase.length > 0) return exception('numero_connu_base', 'R4, §5.3 T6');
    if (e.fil.etat === 'EN_ATTENTE_NUMERO_COMMANDE') return exception('t6_deja_envoye', '§5.3 T6');
    return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T6', motif: 'e_mail_a_numero_absent', regle: '§4 e-mail A, T6' });
  }
  if (numeroRetenu === null) {
    // Point 9 : le n° manque et la route en a besoin ; T9 le demande si la reprise peut aboutir (T4 est interdit après T9).
    if (!JOIGNABLES_APRES_T9.includes(intention)) return exception('numero_absent', '§4 ligne n° absent, C11');
    doute = 'numero_absent';
    return demanderPrecision('numero_commande');
  }

  // --- Lecture de la commande ---
  diag.etape = 'donnees';
  const cmd: CommandeLue | undefined = e.commandes[numeroRetenu];
  if (cmd === undefined) return exception('numero_introuvable', '§2 étape 3, §4');
  if (!cmd.etatRelu) return exception('etat_non_relu', 'R14 a');
  // C15 : CarrierCode et StateCode dans les listes connues ; une valeur inconnue est une exception (et une alerte).
  if (cmd.carrierCode !== null && !CARRIER_CONNU.test(cmd.carrierCode)) return exception('code_transporteur_inconnu', 'C15');
  if (![cmd.etat, ...cmd.etatsColis].every((c) => STATE_CODES_CONNUS.includes(c))) return exception('state_code_inconnu', 'C15');
  if (cmd.casEnregistre) return exception('commande_deja_traitee', 'R11 f');
  if (cmd.annulee || cmd.etat === 6) return exception('commande_annulee', '§3.1');

  // R5 : cohérence temporelle, « dernière commande », fenêtre d'âge d'un n° faible.
  // Une référence temporelle étrangère n'est pas vérifiable par R5 : exception plutôt qu'une commande peut-être fausse.
  if (L.referenceTemporelleEtrangere) return exception('reference_temporelle_non_verifiee', 'R5, §2 étape 1');
  const refs = referencesTemporelles(uniteBrute, partiesParis(maintenant).jourSemaine);
  for (const r of refs) {
    const plage: [number, number] | null =
      r.evenement === 'commande'
        ? cmd.creeeIlYaJours !== null
          ? [cmd.creeeIlYaJours, cmd.creeeIlYaJours]
          : cmd.expedieeIlYaJours !== null
            ? [cmd.expedieeIlYaJours, Infinity]
            : cmd.livreeIlYaJours !== null
              ? [cmd.livreeIlYaJours, Infinity]
              : null
        : r.evenement === 'expedition'
          ? cmd.expedieeIlYaJours !== null
            ? [cmd.expedieeIlYaJours, cmd.expedieeIlYaJours]
            : cmd.livreeIlYaJours !== null
              ? [cmd.livreeIlYaJours, Infinity]
              : null
          : cmd.livreeIlYaJours !== null
            ? [cmd.livreeIlYaJours, cmd.livreeIlYaJours]
            : null;
    if (plage === null) continue;
    if (!(r.jours[0] - 1 <= plage[1] && r.jours[1] + 1 >= plage[0])) return exception('reference_temporelle_incompatible', 'R5');
  }
  if (DERNIERE.some((re) => contient(L.replie, re))) {
    const nombre = (n: string | null): number => (n === null ? 0 : Number(chiffres(n)));
    const plusRecente = e.autresCommandes.some((a) => {
      if (a.etat === 6) return false;
      if (a.creeeIlYaJours !== null && cmd.creeeIlYaJours !== null) return a.creeeIlYaJours < cmd.creeeIlYaJours;
      return nombre(a.numero) > nombre(cmd.numero);
    });
    if (plusRecente) return exception('pas_la_plus_recente', 'R5, R4');
  }
  if (numeroFaible && !plausible(cmd, intention)) return exception('numero_faible_hors_fenetre', 'R5');

  // R6 : commande concurrente plausible.
  const concurrentes = e.autresCommandes.filter((a: AutreCommande) => plausible(a, intention));
  if (concurrentes.length > 0) return exception('commande_concurrente_plausible', 'R6', { lecture: false });

  // Identité (C7, R13).
  const voie1 = premiereVoie(cmd);
  const voie2 = cmd.codePostal !== null && codesPostaux(uniteBrute).includes(cmd.codePostal);
  // Voie 3 : raison sociale déclarée par A et B (sortie du schéma), égale à celle de Shopify et lue en mots entiers dans le texte.
  const rsShopify = cmd.raisonSociale === null ? '' : plier(cmd.raisonSociale);
  const voie3 =
    rsShopify !== '' &&
    e.A?.raisonSociale != null &&
    e.B?.raisonSociale != null &&
    plier(e.A.raisonSociale) === rsShopify &&
    plier(e.B.raisonSociale) === rsShopify &&
    suiteDeMots(jetons(plier(uniteBrute)), jetons(rsShopify));
  const corrobore = !(voie1 || voie2 || voie3) && e.corroboration;
  const confirmee = voie1 || voie2 || voie3 || e.corroboration;
  diag.identiteConfirmee = confirmee;
  if (!confirmee) {
    return exception('identite_non_confirmee', 'R13 c, §4 ligne rétractation identité non confirmée', {
      lecture: intention === 'retractation',
    });
  }

  // =============== Table intention × état réel (§3.1) ===============
  diag.etape = 'table';
  // R7, §3.1 dernier paragraphe : un écart ParcelLines / OrderLines avec toute autre intention concordante que l'erreur de
  // préparation (suivi, livré non reçu ; la rétractation le teste plus bas) va en exception, l'écart est mentionné dans la fiche.
  if ((intention === 'suivi_colis' || intention === 'point_relais' || intention === 'livre_non_recu') && cmd.ecartParcelOrderLines === true)
    return exception('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7');
  const prenom = prenomPour(cmd, voie1);
  const etat = cmd.etat;
  switch (intention) {
    case 'point_relais':
    case 'suivi_colis': {
      // T12 : l'intention point_relais n'a de ligne que pour l'état 70 ; ailleurs, l'exception d'avant le branchement (déjà en place).
      if (intention === 'point_relais' && etat !== 70) return exception('intention_point_relais_sans_flux', '§3.1');
      if (etat === 90) return exception('suivi_90_ambigu', '§3.1 suivi 90');
      if (cmd.remboursement || cmd.retourExistant) return exception('commande_deja_traitee', '§3.1 règle générale');
      // T10 (cas A) : commande 1 ou 25, ou 30 sans aucun colis ; Shopify non traitée (sinon Futurlog et Shopify se contredisent, C9) ;
      // créée il y a au plus FENETRE_R6_JOURS jours (au-delà, une préparation « imminente » est une anomalie). Le colis colisé (35, lu 30)
      // garde A2 plus bas. Identité : voie 1, 2 ou 3 seulement (T10 divulgue le n° de commande, aucune variante sans n°).
      if ([1, 25].includes(etat) || (etat === 30 && !cmd.colise && cmd.etatsColis.length === 0)) {
        if (cmd.fulfillment !== 'UNFULFILLED') return exception('etat_incoherent_futurlog_shopify', '§3.1 A, C9');
        if (cmd.creeeIlYaJours === null || cmd.creeeIlYaJours > COMMANDE_EN_PREPARATION_MAX_JOURS)
          return exception('commande_en_preparation_trop_ancienne', '§3.1 A (fenêtre R6, 15 jours calendaires)');
        if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T10 divulgue le n°)');
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T10', motif: 'commande_en_preparation', regle: '§3.1 A, T10 (2026-11-15)', prenom });
      }
      // T12 (état 70) : tous les colis à 70 ; identité comme T10 ; le lien doit être conforme (core/route/lien-suivi.ts).
      if (etat === 70) {
        pointRelaisAGarder = false;
        const replie = plier(texteLu);
        if (RETRAIT_EN_DIFFICULTE.some((m) => contient(replie, m))) return exception('retrait_en_difficulte', '§3.1 suivi 70, T12 (retrait en difficulté, 2026-11-16)');
        if (cmd.etatsColis.length === 0 || !cmd.etatsColis.every((c) => c === 70)) return exception('etats_colis_non_homogenes', '§3.1 suivi 70, T12');
        if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T12 divulgue le n°)');
        const lien = lienSuiviConforme(cmd.colisSuivi);
        if (!lien.ok && lien.refus === 'lien_suivi_absent') return exception('lien_suivi_absent', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)');
        if (!lien.ok) return exception('lien_suivi_non_conforme', '§3.1 suivi 70, T12 (lien de suivi, 2026-11-15)');
        return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T12', motif: 'colis_au_point_relais', regle: '§3.1 suivi 70, T12 (2026-11-15)', prenom });
      }
      if (intention === 'point_relais') return exception('intention_point_relais_sans_flux', '§3.1');
      if (etat === 30) {
        if (!cmd.colise) return exception('trente_non_colise_sans_ligne', '§3.1 règle générale');
        // « Colisé » suppose Shopify UNFULFILLED (§3.1) ; sinon Futurlog et Shopify se contredisent (C9).
        if (cmd.fulfillment !== 'UNFULFILLED') return exception('etat_incoherent_futurlog_shopify', '§3.1 colisé, C9');
        if (cmd.ageColisageMinJO !== null && cmd.ageColisageMinJO > 1) return ligneC();
        if (cmd.ageColisageMaxJO !== null && cmd.ageColisageMaxJO <= 1) {
          return avecEnvoi({
            route: 'flux_1_A2',
            codeMessage: 'T1',
            motif: 'colisee_en_attente',
            regle: '§3.1 A2, T1',
            prenom,
          });
        }
        return exception('historique_colisage_insuffisant', '§3.1 âge du colisage');
      }
      if ([40, 55, 60].includes(etat)) {
        if (cmd.immobileJO === null) return exception('historique_insuffisant', '§3.1 suivi 40/55/60');
        // T11 (cas B, mouvement récent) : 40 depuis la ShippingDate, 55 ou 60 depuis un changement d'état daté par nos passages, moins de
        // RECENT_N_JO jours ouvrés. Au-delà de N (> IMMOBILE_N_JO), la ligne C ne change pas ; entre les deux (égal à N) : exception d'avant.
        const recent = cmd.immobileJO < RECENT_N_JO && (etat === 40 || cmd.changementEtatDate === true);
        if (recent) {
          if (!cmd.etatsColis.every((c) => [40, 55, 60].includes(c))) return exception('etats_colis_non_homogenes', '§3.1 suivi 40/55/60, T11');
          if (!(voie1 || voie2 || voie3)) return exception('identite_non_confirmee', 'R13 c, C7 (T11 divulgue le n°)');
          const lien = lienSuiviConforme(cmd.colisSuivi);
          if (!lien.ok && lien.refus === 'lien_suivi_absent') return exception('lien_suivi_absent', '§3.1 B, T11 (lien de suivi, 2026-11-15)');
          if (!lien.ok) return exception('lien_suivi_non_conforme', '§3.1 B, T11 (lien de suivi, 2026-11-15)');
          return avecEnvoi({ route: 'modele_brow_x', codeMessage: 'T11', motif: 'colis_en_acheminement', regle: '§3.1 B, T11 (2026-11-15)', prenom });
        }
        if (cmd.immobileJO <= IMMOBILE_N_JO) return exception('mouvement_recent_cas_b', '§3.1 suivi 40/55/60 récent');
        if (etat !== 40 && cmd.preuveTransporteur !== true) return exception('preuve_transporteur_absente', 'R14 b');
        return ligneC();
      }
      return exception('etat_sans_ligne', '§3.1 règle générale');
    }
    case 'livre_non_recu': {
      if (etat === 90) {
        if (cmd.etatsColis.length !== 1 || cmd.carrierCode === null || !CARRIER_CONNU.test(cmd.carrierCode))
          return exception('a_verifier_colis_multiples_ou_code_inconnu', '§3.1 livré non reçu 90');
        // Point 10 (Brow.X, 2026-11-10) : pas de T7 pour Mondial Relay ; un ticket Futurlog ouvre la réclamation. Décidé au
        // point 9 (Simon, 2026-11-10) : le livré non reçu, Mondial Relay compris, reste à l'équipe.
        if (cmd.carrierCode.startsWith('MRE'))
          return exception('livre_non_recu_mondial_relay', '§3.1 livré non reçu 90 Mondial Relay (Brow.X, 2026-11-10)');
        // Point 16 sans réponse : le formulaire DPD joint à T7 a une adresse de retour vide.
        if (cmd.carrierCode.startsWith('DPD_') || cmd.carrierCode.startsWith('DPC_'))
          return exception('attestation_dpd_incomplete', '§5.1 T7, formulaire DPD incomplet (Brow.X, point 16 sans réponse)');
        return avecEnvoi({
          route: 'flux_4',
          codeMessage: 'T7',
          motif: 'livre_non_recu_verifications',
          regle: '§3.1 livré non reçu 90, T7',
        });
      }
      if ([40, 55, 60].includes(etat)) return exception('etat_en_retard_possible', '§3.1 livré non reçu 40/55/60');
      if ([1, 25, 30].includes(etat)) return exception('autre_commande_probable', '§3.1 livré non reçu 1/25/30');
      return exception('point_relais_ou_annulee', '§3.1 livré non reçu 70 ; 6');
    }
    case 'retractation': {
      if (!passagesAB.some(preuveDemandeRetour)) return exception('aucune_preuve_de_retour', '§5.3 T3');
      // R8, §2 étape 6 : OrderLines non lues avec un article cité, le veto ne peut pas être levé : exception.
      if (articlesCites.length > 0 && cmd.lignes === null) return exception('lignes_non_lues', 'R8 veto par les données, §2 étape 6');
      if (cmd.lignes !== null && articlesHorsCommande(articlesCites, cmd.lignes))
        return exception('article_hors_commande', 'R8 veto par les données');
      if (etat === 90 && cmd.etatsColis.every((s) => s === 90)) {
        if (cmd.retourExistant || cmd.remboursement) return exception('retour_ou_remboursement_existant', '§3.1 rétractation');
        // R7 : un écart ParcelLines / OrderLines avec une autre intention concordante va en exception (la fiche le mentionne).
        if (cmd.ecartParcelOrderLines === true) return exception('ecart_parcel_lines_autre_intention', '§3.1 dernier paragraphe, R7');
        return avecEnvoi({
          route: 'flux_2',
          codeMessage: 'T3',
          motif: 'retractation_retour',
          regle: '§3.1 rétractation 90, T3',
          prenom,
          variante: corrobore ? 'sans_numero' : null,
        });
      }
      if (etat === 1) return exception('retractation_commande_1_annulation', '§3.1 rétractation 1', { urgente: true });
      return exception('retractation_hors_etat_90', '§3.1 rétractation');
    }
    case 'erreur_preparation': {
      const r10 =
        cmd.fulfillment === 'FULFILLED' && !cmd.articleRembourse && !cmd.commandeIncomplete && !cmd.articleRecuEgalLigneCommandee;
      if (!r10) return exception('commande_incomplete_r10', 'R10');
      if (etat !== 90) return exception('erreur_preparation_hors_90', '§3.1 erreur de préparation');
      if (cmd.etatsColis.length !== 1) return exception('colis_multiples_c8', '§3.1 plusieurs colis, C8');
      if (cmd.ecartParcelOrderLines === null) return exception('parcel_lines_inconnues', '§3.1');
      return avecEnvoi({
        route: 'flux_3',
        codeMessage: 'T4',
        motif: 'erreur_preparation_justificatifs',
        regle: '§3.1 erreur de préparation 90, T4',
        prenom,
      });
    }
    default:
      return exception('intention_sans_ligne', '§3.1 règle générale');
  }

  // --- T9 : contrôles du §4 point 4 et du §5.3, pour deux manques déclarés comme pour un doute du point 9 ---
  function demanderPrecision(manque: Manque): Sortie {
    diag.etape = 't9';
    t9Candidat = true; // R9 : la lecture d'urgence tourne pour tout candidat T9
    // C6 : T9 est exempt de C6, mais « n° introuvable » (étape 3) reste une exception.
    if (numeroRetenu !== null && e.commandes[numeroRetenu] === undefined) return exception('numero_introuvable', 'C6, §2 étape 3');
    // §4 bis.1 « Information déjà donnée » : jamais demander un n° que le message donne.
    // Le manque du n° compte qu'il soit déclaré par A, par B ou par le doute numero_absent ; un n° connu en base pour ce
    // demandeur (R4) est aussi une information déjà donnée.
    const numeroDemande =
      manque === 'numero_commande' || [e.A?.precisionRequise?.manque, e.B?.precisionRequise?.manque].includes('numero_commande');
    if (numeroDemande && numeroRetenu !== null) return exception('precision_numero_deja_donne', '§4 bis.1, §4 point 7');
    if (numeroDemande && e.numerosConnusBase.length > 0) return exception('precision_numero_deja_donne', 'R4, §4 bis.1');
    if (e.fil.modeleDejaEnvoye === 'T9') return exception('seconde_t9_interdite', '§4 point 5');
    if (e.fil.messagesSortants > 0) return exception('t9_pas_premier_envoi', '§5.3 T9');
    // Vetos du §2.1 et signaux de R8 : la santé d'abord (liste du point 9), puis seules les familles que la reprise peut
    // lever passent (point 9) ; livré non reçu, non.
    if (familles.sante || signauxEffectifs().has('sante')) return exception('veto_sante', '§4 point 4, §5.3 T9');
    // Sous-types de R8, lus chez A et chez B (en divergence, un seul peut le porter) : le lexique peut manquer le signal.
    const sousTypeR8 = [e.A?.sousType, e.B?.sousType].map((st) => sousTypeLu(st ?? null)).find((st) => st !== null);
    if (sousTypeR8 === 'portail_en_echec') return exception('sous_type_portail_en_echec', 'R8 parcours_deja_tente, §5.3 T9');
    if (sousTypeR8 !== undefined) return exception(`sous_type_${sousTypeR8}`, 'R8 veto par les données, §5.3 T9');
    const bloquantes = famillesActives.filter((f) => !FAMILLES_ADMISES_T9.includes(f));
    if (bloquantes.length > 0 || famillesActives.length > 1 || livreNonRecu || signauxEffectifs().size > 0)
      return exception('veto_t9', '§5.3 T9');
    if (nonAncres.length > 0) return exception('numero_probable_non_ancre', 'R5');
    if (urgenceR9(false)) return exception('urgence_prime_sur_precision', '§4 point 4, R9');
    const urgentIndice = [e.A?.intention, e.B?.intention].some(
      (i) => i === 'annulation' || i === 'modification' || (i === 'retractation' && L.indiceTemporel),
    );
    if (urgentIndice) return exception('urgence_prime_sur_precision', '§4 point 4', { lecture: true });
    // §4 bis.1 « Question inutile » : jamais face à une lecture erreur_preparation, produit_defectueux ou livre_non_recu, avec
    // ou sans divergence (sonde PE : A = B, même manque). La reprise mènerait à T4, T6 ou T7, interdits après T9 (C11), ou à un
    // défaut que l'équipe lit sans question. Les divergences sortent plus haut (divergence_non_joignable) ; dernier contrôle,
    // il ne remplace aucun autre motif.
    if ([e.A, e.B].some((c) => c !== null && !admiseT9(c.intention)))
      return exception('t9_reprise_impossible', '§4 point 7, §4 bis.1, C11');
    const cmdT9 = numeroRetenu === null ? undefined : e.commandes[numeroRetenu];
    return avecEnvoi({
      route: 'modele_brow_x',
      codeMessage: 'T9',
      motif: 't9_precision',
      regle: doute === null ? '§4 T9, §5.3 T9' : `§4 point 7 (${doute}), §5.3 T9`,
      variante: manque,
      prenom: cmdT9 === undefined ? null : prenomPour(cmdT9, premiereVoie(cmdT9)),
    });
  }

  // --- Ligne C : ticket Futurlog puis modèle de réclamation ---
  function ligneC(): Sortie {
    if (e.contexte.ticketF1 === 'ambigu') return exception('ecriture_futurlog_ambigue', '§6');
    return avecEnvoi({
      route: 'flux_1_C',
      codeMessage: 'T2',
      motif: 'colis_immobile_reclamation',
      regle: '§3.1 ligne C, F1 puis T2',
      actions: ['F1'],
    });
  }

  function articlesHorsCommande(cites: string[], lignes: string[]): boolean {
    const l = lignes.map(plier);
    return cites.some((a) => {
      const p = plier(a);
      return !l.some((x) => x.includes(p) || p.includes(x));
    });
  }

  // Première voie d'identité (C7, R13) : même e-mail, expéditeur authentifié, sans Reply-To différent.
  function premiereVoie(c: CommandeLue): boolean {
    return c.emailIdentique && e.expediteur.authentifie && !e.expediteur.replyToDifferent;
  }

  function prenomPour(c: CommandeLue, voie1: boolean): string | null {
    if (!voie1 || c.prenom === null) return null;
    const p = plier(c.prenom);
    if (p === '' || /\d|@/.test(c.prenom) || MOTS_COMMERCIAUX.includes(p)) return null;
    const dansTexte = jetons(plier(uniteBrute)).includes(p);
    const dansAffichage = e.expediteur.nomAffichage !== null && jetons(plier(e.expediteur.nomAffichage)).includes(p);
    return dansTexte || dansAffichage ? c.prenom : null;
  }

  // --- Envoi : cadence (C2, C14), T1, modes (a) et (b) ---
  function avecEnvoi(p: {
    route: Route;
    codeMessage: CodeMessage;
    motif: string;
    regle: string;
    actions?: CodeAction[];
    prenom?: string | null;
    variante?: string | null;
  }): Sortie {
    const code = p.codeMessage;
    // C11, §5.3 T9 : après T9, jamais T4, T6 ni T7 (seconde demande) ; les actions de la route reprise restent permises, une fois : T1, T3,
    // F1 puis T2, et T10, T11, T12 (suivi, branchés le 2026-11-15 : la reprise d'un suivi dont le n° manquait aboutit à la ligne A, B ou point relais).
    if ((e.fil.etat === 'EN_ATTENTE_PRECISION' || e.fil.modeleDejaEnvoye === 'T9') && (code === 'T4' || code === 'T6' || code === 'T7'))
      return exception('seconde_demande', 'C11, §5.3 T9');
    const bloqueAujourdhui = MESSAGES_BLOQUES.includes(code);
    const recuLe =
      e.messages.length > 0
        ? new Date(Math.max(...e.messages.map((m) => new Date(m.recuLe).getTime())))
        : new Date(maintenant.getTime() - 24 * 3600000);
    // D14 : un passage peut tourner un jour férié, mais Futurlog n'y enlève rien ; T1 attend sans compteur le passage suivant
    // d'un jour ouvré (A0), où la décision est recalculée. Ni exception ni « après enlèvement ».
    if (code === 'T1') {
      const jour = partiesParis(maintenant);
      if (!estJourOuvre(jour.annee, jour.mois, jour.jour))
        return aucuneAction('t1_report_jour_non_ouvre', '§5.3 T1, C2 (Brow.X, 2026-11-10, point 14)');
    }
    // Mode (b) : brouillon T1 au passage de 11 h seulement ; un passage inconnu (null) n'est pas un accord.
    if (code === 'T1' && e.contexte.mode === 'b' && e.contexte.passage !== '11h')
      return exception(e.contexte.passage === '16h' ? 'brouillon_t1_a_16h' : 'brouillon_t1_hors_11h', '§4 bis.2 point 3, §5.3 T1');
    let envoi = prochainEnvoi(maintenant, recuLe, code === 'T1');
    if (
      code === 'T1' &&
      (!memeJourParis(envoi, maintenant) || minutesDansLaJournee(envoi) > ENLEVEMENT_AU_PLUS_TARD_MIN)
    )
      return exception('t1_apres_enlevement', '§5.3 T1, C2');
    const { rangDansPassage: rang, plafondParPassage: plafond } = e.contexte;
    if (rang !== null && plafond !== null && rang > plafond) {
      envoi = prochainPassage(envoi, recuLe, code === 'T1');
      // C14 : « T1 avant l'enlèvement inchangé » ; un report qui dépasse l'enlèvement est une exception, jamais un T1 du lendemain.
      if (code === 'T1' && (!memeJourParis(envoi, maintenant) || minutesDansLaJournee(envoi) > ENLEVEMENT_AU_PLUS_TARD_MIN))
        return exception('t1_apres_enlevement', '§5.3 T1, C14');
    }
    const actionsNonMessage = p.actions ?? [];
    return fin({
      route: p.route,
      routeAujourdhui: bloqueAujourdhui ? 'exception' : p.route,
      modele: MODELES[code],
      codeMessage: code,
      actions: actionsNonMessage,
      motif: p.motif,
      regle: p.regle,
      urgente: false,
      prenom: p.prenom ?? null,
      variante: p.variante ?? null,
      envoiAuPlusTot: envoi.toISOString(),
    });
  }

  // L'objet porte-t-il un marqueur (R12 b) ?
  function objetAMarqueur(objet: string): boolean {
    const l = lire(objet);
    return Object.values(l.familles).some(Boolean) || l.signaux.size > 0;
  }
}
