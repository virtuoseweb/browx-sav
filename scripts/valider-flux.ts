// Validation des flux V1 par les VRAIS classifieurs : pour chaque scénario de routage, A (Haiku) et B (Sonnet) lisent le message anonymisé,
// leur sortie remplace l'annotation à la main, router() décide, la route obtenue est comparée à `route_attendue`.
//   node --env-file=<fichier d'environnement> scripts/valider-flux.ts [--flux] [--tous] [--max-usd 5] [--sortie rapport.json] [--a-blanc]
// --a-blanc : aucun appel, les classifications annotées jouent les classifieurs (doit donner 100 % sur les scénarios flux_*).
// Le script ne lit aucun fichier d'environnement lui-même ; la clé vient de ANTHROPIC_API_KEY. Jamais le texte d'un message en sortie.
// Règle d'appel (jobs/passage.ts:983-986) : A et B appelés ensemble, une fois chacun, sur le même objet et la même unité de texte, B avec la
// catégorie du formulaire. Le passage saute l'appel quand le premier routage décide sans classifieur (passage.ts:983) ; ce script ne le reproduit
// pas : le décor des scénarios tire le n° de commande de A (construireEntree), le premier routage sans A y est donc infidèle. La route d'une
// décision sans classifieur ne dépend pas de A ni de B : seul le coût monte.
// Construction de l'entrée du routeur : copie de `construireEntree` de core/route.test.ts (un fichier de test ne s'importe pas : il jouerait ses
// tests), sans ses vérifications de clés redondantes. Tarifs : core/prix-claude.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { premierPassageApres } from '../core/route/calendrier.ts';
import { coutUsd, modeleConnu } from '../core/prix-claude.ts';
import { classifieurA, classifieurB, MODELE_A, MODELE_TRI_B } from '../core/classifieurs.ts';
import type { ResultatClassifieur, UsageClassifieur } from '../core/classifieurs.ts';
import type { ClassifierClient } from '../core/classify.ts';
import { INTENTIONS, MANQUES, router, SIGNAUX } from '../core/route.ts';
import type { AutreCommande, CommandeLue, Entree, Signal, SortieClassifieur } from '../core/route.ts';

export interface Scenario {
  id: string;
  canal: 'formulaire' | 'email' | 'reponse_dans_fil';
  categorie_formulaire: string | null;
  message: string;
  donnees: Record<string, unknown>;
  route_attendue: string;
}
export interface Annotation {
  id: string;
  A: Record<string, unknown>;
  B: Record<string, unknown>;
}

// ---------------------------------------------------------------------------------------------------------
// Construction de l'entrée du routeur (copie fidèle de core/route.test.ts)
// ---------------------------------------------------------------------------------------------------------
const DEFAUTS = {
  maintenant: '2026-11-10T11:00:00+01:00',
  ageMessageParDefautMin: 120,
  numeroDossierParDefaut: '#90000',
  codePostalCommandeEgalFourni: true,
};
const CLES_SANS_EFFET = new Set(['brouillonPersonnalise', 'passageSoirAbsent']);
const CLES_CLASSIFIEUR = ['articles_cites', 'instruction_detectee', 'intention', 'langue', 'mixed', 'numero', 'passages', 'precision_requise', 'signaux', 'sous_type'];

function issueFuturlog(reponse: string): 'confirme' | 'ambigu' {
  return /sans (objet )?Error|sans identifiant|ni identifiant/i.test(reponse) ? 'ambigu' : 'confirme';
}

function enumeration<T extends string>(valeur: unknown, liste: readonly T[], nom: string, id: string): T {
  if (!(typeof valeur === 'string' && (liste as readonly string[]).includes(valeur))) throw new Error(`${id} : ${nom} inconnu`);
  return valeur as T;
}

export function versClassifieur(id: string, brut: Record<string, unknown>): SortieClassifieur {
  if (JSON.stringify(Object.keys(brut).filter((k) => !['intention_seconde', 'passage_premiere', 'passage_seconde'].includes(k)).sort()) !== JSON.stringify(CLES_CLASSIFIEUR)) throw new Error(`${id} : clés d'annotation inattendues`);
  const precision = brut.precision_requise as { manque: string } | null;
  return {
    intention: enumeration(brut.intention, INTENTIONS, 'intention', id),
    sousType: brut.sous_type as string | null,
    numero: brut.numero as string | null,
    langue: brut.langue as string,
    mixed: brut.mixed as boolean,
    ...(brut.intention_seconde == null ? {} : { intentionSeconde: enumeration(brut.intention_seconde, INTENTIONS, 'intention_seconde', id) }),
    ...(typeof brut.passage_premiere === 'string' ? { passagePremiere: brut.passage_premiere } : {}),
    ...(typeof brut.passage_seconde === 'string' ? { passageSeconde: brut.passage_seconde } : {}),
    precisionRequise: precision === null ? null : { manque: enumeration(precision.manque, MANQUES, 'manque', id) },
    instructionDetectee: brut.instruction_detectee as boolean,
    signaux: (brut.signaux as string[]).map((s) => enumeration(s, SIGNAUX, 'signal', id)) as Signal[],
    articlesCites: brut.articles_cites as string[],
    passages: brut.passages as string[],
  };
}

// A et B nuls : premier routage, avant toute lecture des classifieurs (jobs/passage.ts premierRoutage).
export function construireEntree(sc: Scenario, A: SortieClassifieur | null, B: SortieClassifieur | null): Entree {
  const restant: Record<string, unknown> = { ...sc.donnees };
  const prendre = <T>(cle: string): T | undefined => {
    const v = restant[cle] as T | undefined;
    delete restant[cle];
    return v;
  };

  let objet = '';
  let corps = sc.message;
  const om = /^Objet : (.*?)\. Corps(?: vide)?(?: : (.*))?(?:, .*)?$/s.exec(sc.message);
  if (om) {
    objet = om[1]!;
    corps = om[2] ?? '';
  }
  const citations = [...corps.matchAll(/«\s*(.*?)\s*»/g)].map((m) => m[1]!);
  const textes = citations.length > 0 ? citations : [corps];

  let maintenant = DEFAUTS.maintenant;
  const recueLe = prendre<string>('recueLe');
  const heureEnvoi = prendre<string>('heureEnvoi');
  const passage = prendre<string>('passage');
  if (heureEnvoi) maintenant = `2026-11-10T${heureEnvoi}:00+01:00`;
  if (passage === '19h30') maintenant = '2026-11-10T19:30:00+01:00';
  if (recueLe) maintenant = premierPassageApres(new Date(recueLe)).toISOString();
  const ageMin = prendre<number>('ageMessageMinutes');
  const recue = recueLe
    ? new Date(recueLe)
    : new Date(new Date(maintenant).getTime() - (ageMin ?? DEFAUTS.ageMessageParDefautMin) * 60000);

  const etatBrut = prendre<string>('etatFil');
  const etat = (etatBrut ?? (sc.canal === 'reponse_dans_fil' ? 'AUTO' : 'NOUVEAU')) as Entree['fil']['etat'];
  const modeleDejaEnvoye = prendre<string>('modeleDejaEnvoye') ?? null;
  const messagesSortantsDonnes = prendre<number>('messagesSortants');
  const t4 = prendre<number>('t4EnvoyeIlYaJours');
  const humainAnterieur = prendre<boolean>('messageHumainAnterieurAValidation') ?? false;
  const validationHumaine = prendre<boolean>('validationHumaine') ?? false;
  let dossier: 'flux_3' | 'flux_4' | null = null;
  if (etat === 'JUSTIFICATIFS_DEMANDES') dossier = 'flux_3';
  else if (etat === 'ATTESTATION_ATTENDUE') dossier = 'flux_4';
  else if (etat === 'VALIDE_HUMAIN') dossier = t4 !== undefined ? 'flux_3' : humainAnterieur ? 'flux_4' : null;
  const intentionPrevue = prendre<boolean>('intentionPrevue') ?? false;
  const gmailAmbigu = prendre<boolean>('gmailAmbigu') ?? false;
  const sortantDansFil = prendre<boolean>('messageSortantDansFil') ?? false;
  const duBrouillon = prendre<boolean>('messageSortantHumainDepuisBrouillon') ?? false;
  const messageOrigine = prendre<string>('messageOrigine') ?? null;
  const precisionVariante = (prendre<string>('precisionVariante') ?? null) as Entree['fil']['precisionVariante'];

  const commandeTrouvee = prendre<boolean>('commandeTrouvee') ?? true;
  const stateCode = prendre<number>('stateCode');
  const stateCodes = prendre<number[]>('stateCodes');
  const parcels = prendre<number>('parcels') ?? 1;
  const carrierCode = prendre<string>('carrierCode') ?? null;
  const colise = prendre<boolean>('colise') ?? false;
  const historique = prendre<string>('historique');
  const ageMinJO = prendre<number>('ageMinJoursOuvres');
  const ageMaxJO = prendre<number>('ageMaxJoursOuvres');
  const immobile = prendre<number>('immobileJoursOuvres');
  const preuve = prendre<boolean>('preuveTransporteur');
  const livreeIlYa = prendre<number>('livreeIlYaJours');
  const identiteConfirmee = prendre<boolean>('identiteConfirmee');
  const emailIdentique = prendre<boolean>('emailIdentique');
  const cpFourni = prendre<string>('codePostalFourni');
  const cpCommande = prendre<string>('codePostalCommande');
  const prenomShopify = prendre<string>('prenomShopify') ?? null;
  const base = (prendre<string[]>('numeroConnuBase') ?? []).map((n) => `#${n.replace(/\D/g, '')}`);
  const numeroAnnote = A?.numero ?? B?.numero ?? null;
  const cle = base[0] ?? (numeroAnnote !== null ? `#${numeroAnnote.replace(/\D/g, '')}` : DEFAUTS.numeroDossierParDefaut);
  const retourExistant = prendre<boolean>('retourExistant') ?? false;
  const remboursement = prendre<boolean>('remboursement') ?? false;
  const articleRembourse = prendre<boolean>('articleRembourse') ?? false;
  const commandeComplete = prendre<boolean>('commandeComplete');
  const articleRecuEgal = prendre<boolean>('articleRecuEgalLigneCommandee') ?? false;
  const ecart = prendre<boolean>('parcelLinesDifferentOrderLines');
  const fulfillmentDonne = prendre<string>('shopifyFulfillment');
  const casExistant = prendre<boolean>('casExistantTraiteMain') ?? false;
  const relectureAbsente = prendre<boolean>('relectureAbsente') ?? false;
  // SUIVI-COLIS-1202 : lien de suivi du colis (Futurlog TrackingUrl) et fait lu chez le transporteur (Shopify ou page Colis Privé ; null : page sans ligne
  // ou panne, comptées par le passage).
  const lienSuivi = prendre<{ numeroSuivi: string; url: string }>('lienSuivi');
  const suiviTransporteur = prendre<CommandeLue['suiviTransporteur']>('suiviTransporteur');
  // MODELES-MANQUANTS-1202 (point 2) : retour Futurlog annoncé pour la commande ; absent du décor : non lu.
  const colisRetourne = prendre<CommandeLue['colisRetourne']>('colisRetourne');

  const etatsColis = stateCodes ?? Array(parcels).fill(stateCode ?? 90);
  const etatMin = Math.min(...etatsColis);
  const articles = [...new Set([...(A?.articlesCites ?? []), ...(B?.articlesCites ?? [])])];
  const commandes: Record<string, CommandeLue> = {};
  if (commandeTrouvee && stateCode !== undefined) {
    commandes[cle] = {
      numero: cle,
      etat: etatMin,
      etatsColis,
      carrierCode,
      colise,
      ageColisageMinJO: historique === 'absent' ? null : (ageMinJO ?? null),
      ageColisageMaxJO: historique === 'absent' ? null : (ageMaxJO ?? null),
      immobileJO: immobile ?? null,
      preuveTransporteur: preuve ?? null,
      creeeIlYaJours: null,
      expedieeIlYaJours: null,
      livreeIlYaJours: livreeIlYa ?? null,
      etatRelu: !relectureAbsente,
      ...(lienSuivi === undefined ? {} : { colisSuivi: [lienSuivi] }),
      ...(suiviTransporteur === undefined ? {} : { suiviTransporteur }),
      ...(colisRetourne === undefined ? {} : { colisRetourne }),
      ecartParcelOrderLines: ecart ?? null,
      fulfillment: (fulfillmentDonne ?? (etatMin >= 40 ? 'FULFILLED' : 'UNFULFILLED')) as CommandeLue['fulfillment'],
      retourExistant,
      remboursement,
      annulee: etatMin === 6,
      articleRembourse,
      commandeIncomplete: commandeComplete === false,
      articleRecuEgalLigneCommandee: articleRecuEgal,
      lignes: articles.length > 0 ? articles : null,
      casEnregistre: casExistant,
      emailIdentique: emailIdentique ?? identiteConfirmee !== false,
      codePostal: cpCommande ?? (DEFAUTS.codePostalCommandeEgalFourni ? (cpFourni ?? null) : null),
      raisonSociale: null,
      prenom: prenomShopify,
    };
  }
  const autresBrut = prendre<Record<string, unknown>[]>('autresCommandes') ?? [];
  const autresCommandes: AutreCommande[] = autresBrut.map((a) => ({
    numero: (a.n as string | undefined) ?? null,
    etat: a.stateCode as number,
    colise: false,
    creeeIlYaJours: typeof a.creeeIlYaHeures === 'number' ? a.creeeIlYaHeures / 24 : null,
    expedieeIlYaJours: null,
    livreeIlYaJours: (a.livreeIlYaJours as number | undefined) ?? null,
  }));

  const modeBrouillon = prendre<string>('modeBrouillon');
  const mode = prendre<string>('mode');
  const modeEnvoi = prendre<string>('modeEnvoi');
  const futurlogReponse = prendre<string>('futurlogReponse');
  // COLIS-BLOQUE-RUPTURE-1202 : fait « stock du produit » posé par le passage ; même décor que core/route.test.ts (prendre ne rend une clé qu'une fois).
  const stockProduit = prendre<Entree['contexte']['stockProduit']>('stockProduit');
  const contexte: Entree['contexte'] = {
    maintenant,
    mode: modeBrouillon === 'b' || mode === 'b' || modeEnvoi === 'b' ? 'b' : 'a',
    passage: passage === '19h30' ? '19h30' : passage === '11h' ? '11h' : null,
    fermetureDeclaree: prendre<boolean>('fermetureDeclaree') ?? false,
    rangDansPassage: prendre<number>('rangDansPassage') ?? null,
    plafondParPassage: null,
    ticketF1: futurlogReponse === undefined ? null : issueFuturlog(futurlogReponse),
    rebondNotreEnvoi: prendre<boolean>('rebondDeNotreEnvoi') ?? false,
    ticketF1Ouvert: prendre<boolean>('ticketOuvert') ?? false,
    // Étape suite à ses défauts (fusion de deux demandes, point 21 du 2026-12-01) : même décor que core/route.test.ts.
    ...(prendre<boolean>('suiteFusion') === true
      ? { suite: { envoi: prendre<'envoi'>('suiteEnvoi') ?? ('ombre' as const), toursMax: 6, leveeMoteur: true, leveeRedaction: true, fusion: true } } : {}),
    ...(stockProduit === undefined ? {} : { stockProduit }),
  };

  const filsConcurrents = prendre<number>('filsConcurrents') ?? 0;
  const filElu = prendre<boolean>('filElu') ?? true;
  const a2 = prendre<number>('a2EnvoyeIlYaJours');
  const reponseAutomatique = prendre<boolean>('reponseAutomatique') ?? false;

  // SUITE-AUTRE-OMBRE-1203 : lecture de la suite par l'IA, même décor que core/route.test.ts.
  const lectureSuite = prendre<Omit<NonNullable<Entree['lectureSuite']>, 'source'>>('lectureSuite');
  const entree: Entree = {
    contexte,
    canal: sc.canal,
    categorie: sc.categorie_formulaire,
    objet,
    messages: textes.map((texte) => ({ texte, recuLe: recue.toISOString() })),
    texteMasque: '',
    piecesJointes: prendre<number>('piecesJointes') ?? 0,
    ...(prendre<boolean>('piecesImagesSeules') === true ? { piecesImagesSeules: true as const } : {}), // PIECE-JOINTE-OMBRE-1203 : même décor que core/route.test.ts
    imagesEnLigneKo: prendre<number>('imageEnLigneKo') !== undefined ? [sc.donnees.imageEnLigneKo as number] : [],
    exclusion: reponseAutomatique ? 'reponse_automatique' : null,
    expediteur: {
      adresseBrowX: prendre<boolean>('expediteurAdresseBrowX') ?? false,
      authentifie: prendre<boolean>('authentifie') ?? true,
      replyToDifferent: prendre<boolean>('replyToDifferent') ?? false,
      nomAffichage: null,
    },
    fil: {
      etat,
      messagesSortants: messagesSortantsDonnes ?? (modeleDejaEnvoye !== null || sc.canal === 'reponse_dans_fil' ? 1 : 0),
      modeleDejaEnvoye,
      messageOrigine,
      precisionVariante,
      numeroDossier: dossier !== null ? cle : null,
      dossier,
      validationHumaine,
      messageHumainPosterieurAValidation: false,
      dossierDejaTicket: false,
      t6Envoye: false,
      reponduParBrouillon: duBrouillon,
      envoiAmbigu: intentionPrevue && gmailAmbigu ? { messageSortantDansFil: sortantDansFil } : null,
    },
    A,
    B,
    commandes,
    autresCommandes,
    numerosConnusBase: base,
    historiqueEnvois: a2 !== undefined ? [{ modele: 'client-colisee-en-attente', ilYaJours: a2 }] : [],
    doublons: { autresFils: filsConcurrents, elu: filElu },
    corroboration: false,
    ...(lectureSuite === undefined ? {} : { lectureSuite: { ...lectureSuite, source: 'ia' as const } }),
  };

  // Clés redondantes du décor : consommées sans effet (leurs vérifications restent dans core/route.test.ts).
  for (const k of ['numeroPresent', 'numeroFaible', 'numeros', 'abDivergent', 'intentions', 'precisionRequise', 'messagesNonRepondus']) prendre(k);
  for (const k of Object.keys(restant)) if (!CLES_SANS_EFFET.has(k)) throw new Error(`${sc.id} : clé de donnees inconnue « ${k} »`);
  return entree;
}

// ---------------------------------------------------------------------------------------------------------
// Mesure
// ---------------------------------------------------------------------------------------------------------
export interface Classifieurs {
  // `id` : identifiant du scénario, ignoré par les vrais classifieurs (sert aux annotations de --a-blanc).
  A: (e: { objet: string; texte: string }, id: string) => Promise<ResultatClassifieur>;
  B: (e: { objet: string; texte: string; categorie: string | null }, id: string) => Promise<ResultatClassifieur>;
}

// Champs dont la valeur est un code fermé, donc imprimable ; les autres (n°, passages, articles, sous-type) : nom seul.
const CHAMPS_CODES = new Set(['intention', 'langue', 'mixed', 'precision_requise', 'instruction_detectee', 'signaux']);
export interface EcartChamp { classifieur: 'A' | 'B'; champ: string; annote?: unknown; obtenu?: unknown }

const chiffres = (v: string | null): string => (v ?? '').replace(/\D/g, '');
function valeursComparees(s: SortieClassifieur): Record<string, unknown> {
  return {
    intention: s.intention,
    sous_type: s.sousType,
    numero: chiffres(s.numero),
    langue: s.langue,
    mixed: s.mixed,
    precision_requise: s.precisionRequise?.manque ?? null,
    instruction_detectee: s.instructionDetectee,
    signaux: [...s.signaux].sort(),
    articles_cites: [...s.articlesCites].sort(),
  };
}
export function ecartsClassification(nom: 'A' | 'B', annote: SortieClassifieur, obtenu: SortieClassifieur): EcartChamp[] {
  const a = valeursComparees(annote);
  const o = valeursComparees(obtenu);
  const ecarts: EcartChamp[] = [];
  for (const champ of Object.keys(a)) {
    if (JSON.stringify(a[champ]) === JSON.stringify(o[champ])) continue;
    ecarts.push(CHAMPS_CODES.has(champ) ? { classifieur: nom, champ, annote: a[champ], obtenu: o[champ] } : { classifieur: nom, champ });
  }
  return ecarts;
}

export interface Compte { scenarios: number; concordants: number; divergents: number; erreurs: number; nonJoues: number }
export interface Divergence { id: string; attendue: string; obtenue: string; champs: EcartChamp[] }
export interface UsageModele extends UsageClassifieur { appels: number; coutUsd: number }
export interface Rapport {
  mode: 'reel' | 'a_blanc';
  tous: boolean;
  plafondUsd: number;
  arret: null | 'plafond' | 'fatale';
  parFlux: Record<string, Compte>;
  divergences: Divergence[];
  fauxPositifs: { id: string; attendue: string; obtenue: string }[];
  erreurs: { id: string; classifieur: 'A' | 'B'; motif: string }[];
  // Modèles réellement joués par A et B (lus sur les résultats, pas sur les options).
  modeles: { A: string | null; B: string | null };
  jetons: Record<string, UsageModele>;
  coutUsd: number;
}

export interface Options {
  tous: boolean;
  maxUsd: number;
  aBlanc: boolean;
  concurrence?: number;
}

const FLUX = ['flux_1_A2', 'flux_1_C', 'flux_2', 'flux_3', 'flux_4'];
const compteVide = (): Compte => ({ scenarios: 0, concordants: 0, divergents: 0, erreurs: 0, nonJoues: 0 });

export function classifieursAnnotes(annotations: Annotation[]): Classifieurs {
  const parId = new Map(annotations.map((a) => [a.id, a]));
  const rendre = (nom: 'A' | 'B', id: string): Promise<ResultatClassifieur> => {
    const ann = parId.get(id);
    if (!ann) throw new Error(`${id} : annotation absente`);
    return Promise.resolve({
      ok: true,
      modele: nom === 'A' ? MODELE_A : MODELE_TRI_B,
      sortie: versClassifieur(id, ann[nom]),
      usage: { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 },
    });
  };
  return { A: (_e, id) => rendre('A', id), B: (_e, id) => rendre('B', id) };
}

export async function valider(
  scenarios: Scenario[],
  annotations: Annotation[],
  classifieurs: Classifieurs,
  options: Options,
): Promise<Rapport> {
  const retenus = scenarios.filter((s) => options.tous || s.route_attendue.startsWith('flux_'));
  const annoteParId = new Map(annotations.map((a) => [a.id, a]));
  const parFlux: Record<string, Compte> = {};
  if (!options.tous) for (const f of FLUX) parFlux[f] = compteVide();
  const rapport: Rapport = {
    mode: options.aBlanc ? 'a_blanc' : 'reel',
    tous: options.tous,
    plafondUsd: options.maxUsd,
    arret: null,
    parFlux,
    divergences: [],
    fauxPositifs: [],
    erreurs: [],
    modeles: { A: null, B: null },
    jetons: {},
    coutUsd: 0,
  };
  const compte = (cle: string): Compte => (parFlux[cle] ??= compteVide());
  for (const sc of retenus) compte(sc.route_attendue).scenarios++;

  const compterUsage = (r: ResultatClassifieur): void => {
    const j = (rapport.jetons[r.modele] ??= { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, appels: 0, coutUsd: 0 });
    j.appels++;
    j.inputTokens += r.usage.inputTokens;
    j.outputTokens += r.usage.outputTokens;
    j.cacheCreationTokens += r.usage.cacheCreationTokens;
    j.cacheReadTokens += r.usage.cacheReadTokens;
    const cout = modeleConnu(r.modele) ? coutUsd(r.modele, r.usage) : 0;
    j.coutUsd += cout;
    rapport.coutUsd += cout;
  };

  const jouer = async (sc: Scenario): Promise<void> => {
    const c = compte(sc.route_attendue);
    let obtenue: string;
    let ecarts: EcartChamp[] = [];
    try {
      const premier = construireEntree(sc, null, null);
      const objet = premier.objet;
      // Réponse à une demande de précision : l'unité classée garde le message d'origine (core/route.ts, reclassification R3), comme les annotations.
      const origine = premier.fil.etat === 'EN_ATTENTE_PRECISION' && premier.fil.messageOrigine ? [premier.fil.messageOrigine] : [];
      const texte = [...origine, ...premier.messages.map((m) => m.texte)].join('\n\n');
      const [rA, rB] = await Promise.all([classifieurs.A({ objet, texte }, sc.id), classifieurs.B({ objet, texte, categorie: sc.categorie_formulaire }, sc.id)]);
      compterUsage(rA);
      compterUsage(rB);
      rapport.modeles.A = rA.modele;
      rapport.modeles.B = rB.modele;
      for (const [nom, r] of [['A', rA], ['B', rB]] as const) {
        if (!r.ok) {
          rapport.erreurs.push({ id: sc.id, classifieur: nom, motif: `${r.erreur.motif}${r.erreur.champ ? `_${r.erreur.champ}` : ''}` });
          if (r.erreur.fatale) rapport.arret = 'fatale';
        }
      }
      if (!rA.ok || !rB.ok) {
        c.erreurs++;
        return;
      }
      obtenue = router(construireEntree(sc, rA.sortie, rB.sortie)).route;
      const ann = annoteParId.get(sc.id);
      if (ann) ecarts = [...ecartsClassification('A', versClassifieur(sc.id, ann.A), rA.sortie), ...ecartsClassification('B', versClassifieur(sc.id, ann.B), rB.sortie)];
    } catch {
      c.erreurs++;
      rapport.erreurs.push({ id: sc.id, classifieur: 'A', motif: 'construction' });
      return;
    }
    if (obtenue === sc.route_attendue) c.concordants++;
    else {
      c.divergents++;
      rapport.divergences.push({ id: sc.id, attendue: sc.route_attendue, obtenue, champs: ecarts });
      if (obtenue.startsWith('flux_') && !sc.route_attendue.startsWith('flux_')) rapport.fauxPositifs.push({ id: sc.id, attendue: sc.route_attendue, obtenue });
    }
  };

  let suivant = 0;
  const travailleur = async (): Promise<void> => {
    for (;;) {
      if (rapport.arret === 'fatale') return;
      if (rapport.coutUsd > options.maxUsd) {
        rapport.arret = 'plafond';
        return;
      }
      const i = suivant++;
      if (i >= retenus.length) return;
      await jouer(retenus[i]!);
    }
  };
  const n = Math.min(options.concurrence ?? 4, 4);
  await Promise.all(Array.from({ length: n }, () => travailleur()));

  // Scénarios jamais lancés (plafond ou erreur fatale) : comptés à part, jamais concordants.
  for (const sc of retenus.slice(Math.min(suivant, retenus.length))) compte(sc.route_attendue).nonJoues++;
  rapport.divergences.sort((a, b) => a.id.localeCompare(b.id));
  rapport.erreurs.sort((a, b) => a.id.localeCompare(b.id));
  return rapport;
}

export function codeSortie(r: Rapport): number {
  if (r.arret === 'fatale') return 2;
  const incomplet = r.arret !== null || Object.values(r.parFlux).some((c) => c.nonJoues > 0);
  return r.divergences.length === 0 && r.erreurs.length === 0 && !incomplet ? 0 : 1;
}

export function afficher(r: Rapport, ecrire: (ligne: string) => void): void {
  ecrire(`modèles : A ${r.modeles.A ?? 'aucun appel'}, B ${r.modeles.B ?? 'aucun appel'}`);
  ecrire(`mode ${r.mode}${r.tous ? ' (tous les scénarios)' : ''}, plafond ${r.plafondUsd} USD${r.arret ? `, ARRÊT ${r.arret}` : ''}`);
  for (const [flux, c] of Object.entries(r.parFlux)) {
    ecrire(`${flux} : ${c.scenarios} scénarios, ${c.concordants} concordants, ${c.divergents} divergents, ${c.erreurs} erreurs${c.nonJoues ? `, ${c.nonJoues} non joués` : ''}`);
  }
  for (const d of r.divergences) {
    const champs = d.champs.map((e) => (e.annote === undefined && e.obtenu === undefined ? `${e.classifieur}.${e.champ}` : `${e.classifieur}.${e.champ} ${JSON.stringify(e.annote)} -> ${JSON.stringify(e.obtenu)}`));
    ecrire(`divergence ${d.id} : attendue ${d.attendue}, obtenue ${d.obtenue}${champs.length ? ` ; champs : ${champs.join(', ')}` : ''}`);
  }
  for (const e of r.erreurs) ecrire(`erreur ${e.id} : ${e.classifieur} ${e.motif}`);
  if (r.tous) for (const f of r.fauxPositifs) ecrire(`faux positif ${f.id} : attendue ${f.attendue}, obtenue ${f.obtenue}`);
  for (const [m, j] of Object.entries(r.jetons)) {
    ecrire(`jetons ${m} : ${j.appels} appels, entrée ${j.inputTokens}, sortie ${j.outputTokens}, cache écrit ${j.cacheCreationTokens}, cache lu ${j.cacheReadTokens}, ${j.coutUsd.toFixed(4)} USD`);
  }
  ecrire(`coût estimé total : ${r.coutUsd.toFixed(4)} USD`);
}

export interface Arguments { tous: boolean; maxUsd: number; sortie: string | null; aBlanc: boolean; modeleB: string }
export function lireArguments(argv: string[]): Arguments | string {
  const a: Arguments = { tous: false, maxUsd: 5, sortie: null, aBlanc: false, modeleB: MODELE_TRI_B };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
    if (v === '--flux') continue; // défaut : les scénarios dont la route attendue commence par flux_
    else if (v === '--tous') a.tous = true;
    else if (v === '--a-blanc') a.aBlanc = true;
    else if (v === '--max-usd') {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n <= 0) return '--max-usd attend un nombre positif';
      a.maxUsd = n;
    } else if (v === '--modele-b') {
      const m = argv[++i];
      if (!m || !modeleConnu(m)) return '--modele-b attend un modèle au tarif connu (core/prix-claude.ts)';
      a.modeleB = m;
    } else if (v === '--sortie') {
      const f = argv[++i];
      if (!f) return '--sortie attend un fichier';
      a.sortie = f;
    } else return `argument inconnu : ${v}`;
  }
  return a;
}

// classifieurB prend le modèle en 4e paramètre (défaut MODELE_TRI_B) : le script rejoue B sur un autre modèle sans envelopper le client.
export function classifieursReels(client: ClassifierClient, modeleB: string = MODELE_TRI_B): Classifieurs {
  return {
    A: (e) => classifieurA(client, e),
    B: (e) => classifieurB(client, e, {}, modeleB),
  };
}

async function main(argv: string[]): Promise<number> {
  const a = lireArguments(argv);
  if (typeof a === 'string') {
    console.error(a);
    return 2;
  }
  const scenarios: Scenario[] = JSON.parse(readFileSync(new URL('../fixtures/routage/scenarios.json', import.meta.url), 'utf8'));
  const annotations: Annotation[] = JSON.parse(readFileSync(new URL('../fixtures/routage/classifications.json', import.meta.url), 'utf8'));
  let classifieurs: Classifieurs;
  if (a.aBlanc) classifieurs = classifieursAnnotes(annotations);
  else {
    const cle = process.env.ANTHROPIC_API_KEY ?? '';
    if (cle === '') {
      console.error('ANTHROPIC_API_KEY absente');
      return 2;
    }
    const claude = (await import('../eval/classify-run.ts')).createClient(cle);
    classifieurs = classifieursReels(claude, a.modeleB);
  }
  const rapport = await valider(scenarios, annotations, classifieurs, { tous: a.tous, maxUsd: a.maxUsd, aBlanc: a.aBlanc });
  afficher(rapport, console.log);
  if (a.sortie) writeFileSync(a.sortie, `${JSON.stringify(rapport, null, 2)}\n`);
  return codeSortie(rapport);
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}
