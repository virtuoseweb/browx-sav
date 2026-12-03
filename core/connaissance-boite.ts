// Réponses passées de l'équipe vers la base de connaissance (H12 h, lot K9, conception `h12/ingestion-h13.md` §4.3). Pur : ni base, ni réseau, ni IA.
// Les phrases de l'équipe sont gardées telles quelles après un filtre par phrase ; rien n'est réécrit, aucun appel d'IA. Tout se fait en mémoire :
// seul un texte déjà filtré sort d'ici. Une phrase personnelle (nom, e-mail, téléphone, adresse, n° de commande, santé) refuse la réponse ENTIÈRE :
// son contexte l'est aussi. Le reste est écarté phrase par phrase (politesse, délai, montant, lien, renvoi au cas de la cliente…).
// Écart à la conception : la salutation de tête seule (« Bonjour Prénom, », sa propre ligne) est retirée AVANT le refus personnel ; sinon presque
// toutes les réponses, qui commencent par le prénom de la cliente, seraient refusées. La signature et la formule de fin sont retirées par stripSignature.
// Toute autre phrase, politesse comprise (« Merci Jeanne… »), passe le refus personnel et de santé avant d'être écartée.
// Sortie : une information sans identifiant de fil ni de message, sans date de la réponse, sans adresse ; ou un code de refus (jamais un texte).
import { anonymize, plier, stripQuoted, stripSignature } from './anonymize.ts';
import { controlerInformation, motsDeTitres, motsPlies, sansTitresProduits, santeLue, sensibleBase } from './connaissance-controle.ts';
import type { Source } from './connaissance-controle.ts';
import { paiementConteste } from './exclusions-dures.ts';
import { filtrerGabarit, REGLES_FILTRE, SALUTATION } from './filtre-texte-ia.ts';
import type { RegleFiltre } from './filtre-texte-ia.ts';
import { scan } from './leak-check.ts';
import { donneesPersonnelles } from './modeles.ts';
import { lire, litigeLu } from './route/lexiques.ts';

export const REFUS_BOITE = ['vide', 'donnee_personnelle', 'sante', 'argent_litige', 'sans_phrase', 'sans_produit', 'controle'] as const;
export type RefusBoite = (typeof REFUS_BOITE)[number];
type RegleGardee = Exclude<RegleFiltre, 'salutation' | 'signature'>;
const REGLES_GARDEES = REGLES_FILTRE.filter((r): r is RegleGardee => r !== 'salutation' && r !== 'signature');
export const ECARTS_PHRASE = ['politesse', 'courte', 'reprise', 'modele_service', 'son_cas', 'longue', ...REGLES_GARDEES] as const;
export type EcartPhrase = (typeof ECARTS_PHRASE)[number];

export const REPONSE_BOITE_MAX = 600;
export const PHRASES_MAX = 3;
export const MOTS_MIN = 6;
export const TITRE_SOURCE_BOITE = 'Réponse passée de l’équipe';
// Jamais un mot de la cliente : la question est un gabarit fixe autour du titre de la boutique.
export const QUESTION_BOITE = (titre: string): string => `Que répond l’équipe à propos de ${titre} ?`;

export interface ProduitConnu { produitId: number; titre: string; sujet: string }
// APPRENTISSAGE-EQUIPE-1203 : question que le service a notée quand il a laissé la demande à l'équipe (connaissance_questions : reformulée, sans nom ni
// recopie, contrôlée par CHECK). Elle remplace la question fixe autour du titre ; son produit (ou l'absence de produit : fiche générale) remplace
// l'ancrage par le texte. Jamais un mot de la cliente.
export interface AncreQuestion { question: string; produitId: number | null }
export const SUJET_GENERAL_BOITE = 'Réponse passée de l’équipe';
// `demande` : texte du message de la cliente auquel l'équipe répond (ancrage du produit) ; `cliente` : tous ses messages du fil avant la réponse, demande
// comprise (santé et reprise y sont cherchées : la réponse répond au fil entier, revue K9 S3) ; `reponse` : texte brut du message de l'équipe (citation et
// signature comprises) ; `noms` : noms affichés des en-têtes du fil et noms lus dans les signatures. Tout reste en mémoire.
// `service` (ACCUSES-CONNAISSANCE-BOITE) : textes des modèles d'attente et d'accusé du service (T15, T18, T140 à T143…) ; une phrase qui en reprend cinq mots de suite est
// celle du service, pas celle de l'équipe (un envoi du service que le journal des envois ne connaît pas, un modèle recopié à la main).
export interface ReponseLue { demande: string; cliente: readonly string[]; reponse: string; noms: readonly string[]; service?: readonly string[] }
export interface InformationBoite {
  sujet: string;
  produitId: number | null;
  produitTitre: string | null;
  question: string;
  reponse: string;
  sources: Source[];
}
export type IssueBoite =
  | { ok: true; information: InformationBoite; ecarts: Record<EcartPhrase, number> }
  | { ok: false; refus: RefusBoite; ecarts: Record<EcartPhrase, number> };

const ecartsVides = (): Record<EcartPhrase, number> => Object.fromEntries(ECARTS_PHRASE.map((e) => [e, 0])) as Record<EcartPhrase, number>;
const espaces = (t: string): string => t.replace(/\s+/g, ' ').trim();
const longueur = (t: string): number => [...t].length;
const mots = (t: string): string[] => plier(t.normalize('NFKC')).match(/[\p{L}\p{N}]+/gu) ?? [];

// Salutation de tête, seule sur sa ligne (« Bonjour Jeanne, », « Bonjour, », « Chère Madame, »).
const SALUT = /^(?:bonjour|bonsoir|hello|salut|cher|chere|madame|monsieur)\b[^.!?]{0,60}[,!.]?$/;
// Formule de politesse (début de phrase ou phrase entière), sur le texte plié.
const POLITESSE = /^(?:merci|n'hesitez|nhesitez|je reste a votre|nous restons a votre|nous sommes a votre|je suis a votre|restant a votre|en esperant|esperant|bonne journee|belle journee|bonne soiree|tres bonne|cordialement|bien a vous|a bientot|a tres bientot|au plaisir|avec plaisir|desole|desolee|nous sommes desoles|toute l'equipe|l'equipe)/;
// Renvoi au cas de la cliente : vrai de sa commande, pas un fait durable sur le produit.
const SON_CAS = /\bvotre (?:commande|colis|dossier|livraison|retour|paquet|demande|achat|envoi|facture)\b|\bvos (?:commandes|colis|produits commandes)\b|\bnous (?:vous )?avons (?:bien )?(?:expedie|envoye|recu|rembourse|transmis)|\b(?:a|ont) ete (?:expedie|envoye)/;

// Même règle que produitsNommes (core/connaissance-reponse.ts, égalité vérifiée par un test), recopiée : ce module-là charge le client d'IA, et ce lot
// n'en charge aucun (garde de core/connaissance-isolement.test.ts). Produits dont tous les mots du titre figurent dans le texte, le plus long d'abord.
export function produitsNommesBoite(texte: string, titres: readonly { produitId: number; titre: string }[]): number[] {
  const vus = new Set(mots(texte));
  return titres
    .map((t) => ({ id: t.produitId, sig: motsPlies(t.titre, 50) }))
    .filter((t) => t.sig.length > 0 && t.sig.every((m) => vus.has(m)))
    .sort((a, b) => b.sig.length - a.sig.length || a.id - b.id)
    .map((t) => t.id)
    .filter((id, i, l) => l.indexOf(id) === i)
    .slice(0, 3);
}

// Phrases d'un texte : une par ligne, puis coupées après . ! ? …
function phrasesDe(texte: string): string[] {
  return texte.split('\n').flatMap((l) => l.split(/(?<=[.!?…])\s+/u)).map(espaces).filter((p) => p !== '');
}

// Cinq mots de suite d'un message de la cliente (n'importe lequel du fil) : la phrase est la sienne, pas celle de l'équipe.
const reprend = (phrase: string, cliente: readonly string[]): boolean => {
  const mp = mots(phrase);
  const mds = cliente.map((t) => ` ${mots(t).join(' ')} `);
  for (let i = 0; i + 5 <= mp.length; i++) {
    const suite = ` ${mp.slice(i, i + 5).join(' ')} `;
    if (mds.some((md) => md.includes(suite))) return true;
  }
  return false;
};

// Une phrase dit-elle quelque chose de personnel ? Contrôles lus sur la phrase aux titres de produits ramenés en minuscules (motsDeTitres), pour
// que « Teinture Sourcils Brun » ne soit pas un nom ; les noms connus du fil restent cherchés quelle que soit leur casse.
function personnelle(phrase: string, noms: string[], motsProduits: ReadonlySet<string>): boolean {
  const s = sansTitresProduits(phrase, motsProduits);
  if (espaces(anonymize(s, noms)) !== espaces(s)) return true;
  if (donneesPersonnelles(phrase).length > 0 || /@/.test(phrase)) return true;
  const p = plier(phrase.normalize('NFKC'));
  if (PERSONNEL_BOITE.some((r) => r.test(p)) || telephoneEnLettres(phrase)) return true;
  return Object.values(scan(s, noms, 'court')).some((n) => n > 0);
}
// Santé propre à la boîte (revue K9) : pathologies, traitements, chirurgie que le lexique partagé du routeur ne lit pas. Local : le lexique partagé fait partie
// de la version du routeur, et ce lot n'y touche pas. Texte plié, début de mot ; jamais « traitement » ni « chute » seuls dans une réponse (« traitement des cils »,
// « freine la chute », « traitement contre la chute » sont des mots de produit : plus de « traitement contre » ici). Pas de radical court qui coïnciderait avec un mot
// de produit (« insuffisant », « tension » seuls).
const SANTE_BOITE = new RegExp(`\\b(?:${[
  'diabet', 'pelade', 'alopeci', 'cancer', 'chimio', 'radiother', 'tumeur', 'leucemi', 'anticoagul', 'psoriasis', 'eczema', 'dermatite', 'rosacee', '(?:hypo|hyper)?thyroid',
  'depressi', 'trichotillomani', 'seroposit', 'vih\\b', 'sida\\b', 'hepatite', 'lupus', 'epilep', 'rhinoplast', 'chirurgie\\b', 'isotretinoin', 'roaccutane', 'cortico',
  'antibiot', 'medicament', 'maladie', 'pathologi', 'sous traitement', 'traitement medical',
  // Complétés (revue du 2026-11-21) : respiratoire, neurologique, gynécologique, vue, articulaire, cardiaque, handicap.
  'asthm', 'migrain', 'endometrio', 'ovaires? polykysti', 'menopaus', 'fibromyalgi', 'arthrit', 'arthrose', 'sclerose', 'parkinson', 'alzheimer', 'autis', 'handicap',
  'mal ?voyan', 'non ?voyan', 'malvoyan', 'aveugle', 'cecite', 'glaucom', 'cataract', 'keratocon', 'conjonctivit', 'blephar', 'ophtalm',
  'hypertension', 'insuffisance (?:renale|cardiaque|hepatique|respiratoire)', 'infarctus', 'avc\\b', 'anemie', 'mucoviscidose', 'crohn', 'vitiligo', 'immunodepress',
].join('|')})`);
// Prudence côté cliente (revue du 2026-11-21) : la réponse de l'équipe répond au fil ENTIER, qui peut parler de pathologie, de traitement médical ou de grossesse sans
// que le lexique ci-dessus le sache. Le fil est refusé dès qu'il contient un de ces mots, SAUF les tournures de produit reconnues (« traitement des cils »,
// « traitement contre la chute », « traitement capillaire »). Texte plié, apostrophes normalisées.
const COSMETIQUE = /\btraitements? (?:(?:des|du|de la|de l'|d') ?(?:cils|sourcils|cheveux|ongles|poils|peau|visage|barbe|levres)|contre la chute|capillaires?|cosmetiques?|anti ?chute|de beaute|de lissage|keratine|fortifiants?|reparateurs?)/g;
const PRUDENCE_CLIENTE = /\btraitements?\b|\bmedic\w*|\bordonnance|\bmedecin|\bdocteur|\bhopital|\bclinique\b|\boper(?:ation|ee?\b)|\bgreffe|\bdiagnosti|\binfection|\bsymptom|\bsoigne|\bgrossesse|\benceinte|\ballait|\bpathologi/;
// Fil fermé à l'apprentissage (APPRENTISSAGE-EQUIPE-1203) : argent (remboursement, paiement contesté), litige ou plainte, menace. Une question d'information sur les moyens de paiement ou un prix n'est pas un fil d'argent (décision 36, informations de paiement). Lu sur les messages de la
// cliente (la réponse de l'équipe garde son tri phrase par phrase : montant, remboursement, geste). L'identité douteuse de l'expéditrice n'est pas lisible ici.
const argentOuLitige = (t: string): boolean => {
  const l = lire(t);
  return l.remboursement || l.menace || litigeLu(t) || paiementConteste(t);
};
const normalise = (t: string): string => plier(t.normalize('NFKC')).replace(/[’‘ʼ]/g, "'");
const sante = (t: string): boolean => santeLue(t) || sensibleBase(t) || SANTE_BOITE.test(normalise(t));
const santeCliente = (t: string): boolean => sante(t) || PRUDENCE_CLIENTE.test(normalise(t).replace(COSMETIQUE, ' '));
// Données personnelles que les autres contrôles ne lisent pas : téléphone écrit en lettres (« zéro six… », ou sans « zéro » en tête : « six douze trente-quatre… »),
// date ou année de naissance (« née le », « né en mille neuf cent… », date complète d'avant 2016).
const CHIFFRE_LETTRES = '(?:un|deux|trois|quatre|cinq|six|sept|huit|neuf)';
const ANNEE_LETTRES = '(?:mille|mil|deux mille|dix[- ]neuf cent|dix[- ]huit cent)';
const PERSONNEL_BOITE = [
  new RegExp(`\\bzero ${CHIFFRE_LETTRES}\\b`), /\bnee (?:le|en)\b|\bne (?:le \d|en (?:19|20)\d\d)/, /\b\d{1,2}[/.-]\d{1,2}[/.-](?:19\d\d|200\d|201[0-5])\b/,
  new RegExp(`\\bne en ${ANNEE_LETTRES}\\b|\\b(?:mille|mil) (?:neuf|huit) cent\\b|\\bdix[- ]neuf cent\\b|\\b(?:annee|date) de naissance\\b`),
];
const NOMBRES = new Set(['zero', 'un', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'vingt', 'vingts', 'trente', 'quarante', 'cinquante', 'soixante', 'cent', 'cents']);
export const NOMBRES_DE_SUITE_MIN = 5;
// Cinq nombres écrits en lettres à la suite (un « et » entre deux ne casse pas la suite) : un numéro de téléphone dicté, avec ou sans « zéro » en tête.
// Une phrase de produit en a rarement plus de trois (« quatre-vingt-dix secondes »).
function telephoneEnLettres(phrase: string): boolean {
  let suite = 0;
  for (const m of mots(phrase)) {
    if (NOMBRES.has(m)) { suite++; if (suite >= NOMBRES_DE_SUITE_MIN) return true; } else if (m !== 'et') suite = 0;
  }
  return false;
}

function ecartDe(phrase: string, cliente: readonly string[], service: readonly string[], noms: string[], motsProduits: ReadonlySet<string>): EcartPhrase | null {
  const p = plier(phrase.normalize('NFKC').replace(/[’‘ʼ]/g, "'"));
  if (POLITESSE.test(p)) return 'politesse';
  if (mots(phrase).length < MOTS_MIN) return 'courte';
  if (reprend(phrase, cliente)) return 'reprise';
  if (service.length > 0 && reprend(phrase, service)) return 'modele_service';
  if (SON_CAS.test(p)) return 'son_cas';
  const regle = filtrerGabarit(`${SALUTATION}\n${sansTitresProduits(phrase, motsProduits)}`, noms).find((r): r is RegleGardee => r !== 'salutation' && r !== 'signature');
  return regle ?? null;
}

export function lireReponseEquipe(r: ReponseLue, produits: readonly ProduitConnu[], maintenant: Date, ancre?: AncreQuestion): IssueBoite {
  const ecarts = ecartsVides();
  const non = (refus: RefusBoite): IssueBoite => ({ ok: false, refus, ecarts });
  const demande = stripQuoted(r.demande.normalize('NFC'));
  const cliente = [...r.cliente, r.demande].map((t) => stripQuoted(t.normalize('NFC')));
  // La citation de la cliente et la signature ne sont jamais lues comme réponse.
  const texte = stripSignature(stripQuoted(r.reponse.normalize('NFC')));
  const toutes = phrasesDe(texte);
  if (toutes.length > 0 && SALUT.test(plier(toutes[0]!.normalize('NFKC')))) toutes.shift();
  const phrases = toutes;
  if (phrases.length === 0) return non('vide');
  // La réponse répond implicitement à une question de santé : refusée, même si ses phrases n'en parlent pas.
  if (cliente.some(santeCliente)) return non('sante');
  if (cliente.some(argentOuLitige)) return non('argent_litige');
  const noms = [...new Set(r.noms.map((n) => n.trim()).filter((n) => n !== ''))];
  const motsProduits = motsDeTitres(produits.map((p) => p.titre));
  for (const p of phrases) {
    if (personnelle(p, noms, motsProduits)) return non('donnee_personnelle');
    if (sante(p)) return non('sante');
  }
  const gardees: string[] = [];
  for (const p of phrases) {
    const e = ecartDe(p, cliente, r.service ?? [], noms, motsProduits);
    if (e !== null) { ecarts[e]++; continue; }
    if (gardees.length >= PHRASES_MAX) continue;
    if (longueur([...gardees, p].join(' ')) > REPONSE_BOITE_MAX) { ecarts.longue++; continue; }
    gardees.push(p);
  }
  if (gardees.length === 0) return non('sans_phrase');
  const reponse = gardees.join(' ');
  // Ancrage : sans question notée, exactement un produit nommé dans la demande et la réponse ; avec elle, le produit de la question, ou aucun (fiche générale).
  let produit: ProduitConnu | undefined;
  if (ancre === undefined) {
    const ids = produitsNommesBoite(`${demande}\n${texte}`, produits.map((p) => ({ produitId: p.produitId, titre: p.titre })));
    if (ids.length !== 1) return non('sans_produit');
    produit = produits.find((p) => p.produitId === ids[0])!;
  } else if (ancre.produitId !== null) {
    produit = produits.find((p) => p.produitId === ancre.produitId);
    if (produit === undefined) return non('sans_produit');
  }
  const information: InformationBoite = {
    sujet: produit === undefined ? SUJET_GENERAL_BOITE : produit.sujet.trim() === '' ? 'Produit' : produit.sujet,
    produitId: produit?.produitId ?? null, produitTitre: produit?.titre ?? null,
    question: ancre?.question ?? QUESTION_BOITE(produit!.titre), reponse,
    // Date du jour de lecture seulement (jamais celle de la réponse), aucun lien : la source ne mène à aucun fil.
    sources: [{ type: 'equipe', url: null, titre: TITRE_SOURCE_BOITE, lu_le: maintenant.toISOString().slice(0, 10) }],
  };
  // Contrôle final : celui de toute information de l'équipe, plus la barrière de fuite que controlerInformation ne lance pas pour l'origine `equipe`.
  const tout = `${information.question}\n${information.reponse}`;
  if (controlerInformation('equipe', information.question, information.reponse, information.sources, information.sujet).length > 0
    || Object.values(scan(sansTitresProduits(tout, motsProduits), noms, 'court')).some((n) => n > 0)) return non('controle');
  return { ok: true, information, ecarts };
}
