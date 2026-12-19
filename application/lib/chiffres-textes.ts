// Phrases de « Mes chiffres » (§3.2 et §K de la spécification) : le seul fichier qui change les codes et les nombres des calculs (lots V, P, S, D) en
// phrases d'équipe. Toutes passent trouverMotsInterdits (chiffres-textes.spec.ts). Un montant ou un compte absent rend null : l'écran dit l'absence,
// jamais 0. Dates et heures de Paris. Module pur : aucune base, aucune horloge (l'instant est passé).
import type { CodeChoix, PeriodeResolue, Plage } from './chiffres-periodes.ts';
import { SEUIL_COUVERTURE_COUT } from './chiffres-ventes.ts';
import type { AgregatPlage, Decomposition, EcartMesure, JourHisto } from './chiffres-ventes.ts';
import type { ErreurMesuree, IdMethode, MotifMasque, PrevisionMois } from './chiffres-prevision.ts';
import type { IdMoment } from './chiffres-moments.ts';
import type { CodeNoteSav, SortieSav } from './chiffres-sav.ts';
import type { ModeEnvoiService, Traitement } from './chiffres-sav-lecture.ts';
import type { Constat } from './chiffres-axes.ts';
import type { CodeVerdict, Recommandation, Verdict } from './chiffres-produits.ts';
import type { ResultatActualisation } from '../../jobs/ventes-actualiser.ts';

export const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'] as const;
const INTERVALLE_ACTUALISER_S = 120; // même valeur que jobs/ventes-actualiser.ts (anti-rafale) ; vérifiée par contrats-chiffres.spec.ts

const parties = (j: string): [number, number, number] => [Number(j.slice(0, 4)), Number(j.slice(5, 7)), Number(j.slice(8, 10))];
const majuscule = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const ordinal = (n: number, f = false): string => (n === 1 ? (f ? '1re' : '1er') : `${n}e`);

export function jourEnMots(j: string, annee = true): string {
  const [a, m, d] = parties(j);
  return `${d === 1 ? '1er' : d} ${MOIS[m - 1]}${annee ? ` ${a}` : ''}`;
}

export function plageEnMots(p: Plage): string {
  if (p.de === p.a) return `le ${jourEnMots(p.de)}`;
  const [a1, m1, d1] = parties(p.de);
  const [a2, m2] = parties(p.a);
  if (a1 === a2 && m1 === m2) return `du ${d1 === 1 ? '1er' : d1} au ${jourEnMots(p.a)}`;
  if (a1 === a2) return `du ${jourEnMots(p.de, false)} au ${jourEnMots(p.a)}`;
  return `du ${jourEnMots(p.de)} au ${jourEnMots(p.a)}`;
}

const formatHeure = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });
const formatJourParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
export function heureEnMots(d: Date): string {
  const p = formatHeure.formatToParts(d);
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? '0');
  const m = p.find((x) => x.type === 'minute')?.value ?? '00';
  return `${h} h ${m}`;
}
const jourParis = (d: Date): string => formatJourParis.format(d);
const momentEnMots = (d: Date): string => `le ${jourEnMots(jourParis(d), false)} à ${heureEnMots(d)}`;

// ---------- nombres et montants : null reste null ----------

const fmtEntier = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
export function euros(centimes: number | null, devise: string | null): string | null {
  if (centimes === null || devise === null) return null;
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(centimes / 100);
}
export const nombre = (n: number | null): string | null => (n === null ? null : fmtEntier.format(n));
export function pourcent(r: number | null, decimales = 0): string | null {
  if (r === null) return null;
  return new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: decimales, minimumFractionDigits: decimales }).format(r);
}
const pluriel = (n: number, un: string, plusieurs: string): string => `${fmtEntier.format(n)} ${Math.abs(n) > 1 ? plusieurs : un}`;

// Une valeur absente se dit en mots (« aucun chiffre », « incomplet ») ; une valeur présente, même nulle, s'affiche telle quelle.
export function valeurOuAbsence(valeur: string | null, etat: 'ok' | 'incomplet' | 'absent' | 'indisponible'): string {
  if (valeur !== null) return valeur;
  if (etat === 'incomplet') return 'incomplet';
  if (etat === 'indisponible') return 'illisible';
  return 'aucun chiffre';
}

// ---------- période et comparaison ----------

const NOMS_GLISSANTS: Partial<Record<PeriodeResolue['type'], string>> = { '7j': '7 derniers jours', '30j': '30 derniers jours', '12mois': '12 mois glissants', perso: 'Période personnalisée' };
export function libellePeriode(p: PeriodeResolue): string {
  const e = p.etiquette;
  switch (p.type) {
    case 'mois': return `${majuscule(MOIS[e.mois! - 1]!)} ${e.annee}`;
    case 'trimestre': return `${ordinal(e.trimestre!)} trimestre ${e.annee}`;
    case 'semestre': return `${ordinal(e.semestre!)} semestre ${e.annee}`;
    case 'annee': return `Année ${e.annee}`;
    case 'semaine': return `Semaine ${e.semaineIso!.numero} de ${e.semaineIso!.annee}`;
    default: return NOMS_GLISSANTS[p.type]!;
  }
}

const UNITES_ENTIERES: Partial<Record<PeriodeResolue['type'], string>> = { semaine: 'semaines entières', mois: 'mois entiers', trimestre: 'trimestres entiers', semestre: 'semestres entiers', annee: 'années entières' };

// Phrase complète sous le sélecteur : la période choisie, la période comparée, et comment elle a été prise (même nombre de jours, plafonnée, entière,
// de longueur différente) ; sans référence lisible, « pas de comparaison » est dit.
export function phraseComparaison(p: PeriodeResolue): string {
  const courante = majuscule(plageEnMots(p.courante));
  const r = p.reference;
  if (!p.couverture.reference) {
    return `${courante} : la période comparée est avant l'ouverture de la base, pas de comparaison.`;
  }
  const plage = plageEnMots(r.plage);
  const cible = r.genre === 'an-dernier' ? `à la même période l'an dernier, ${plage}` : r.plage.de === r.plage.a ? `au ${plage.replace(/^le /, '')}` : `à la période ${plage}`;
  let precision: string;
  if (r.genre === 'perso' && r.longueursDifferentes) precision = `${p.nbJours} jours contre ${r.nbJours}, comparez aussi par jour`;
  else if (r.plafonnee) precision = `limitée à la fin de ${MOIS[parties(r.naturelle.a)[1] - 1]}`;
  else if (r.entiere) precision = r.longueursDifferentes ? `${UNITES_ENTIERES[p.type] ?? 'périodes entières'} : ${p.nbJours} jours contre ${r.nbJours}, comparez aussi par jour` : (UNITES_ENTIERES[p.type] ?? 'périodes entières');
  else precision = 'même nombre de jours';
  return `${courante}, comparé ${cible} (${precision}).`;
}

// Clés répétées que lireChoix (lot V) a réellement lues : du et au seulement pour une période personnalisée, cdu et cau pour une comparaison personnalisée.
export function clesRepetees(params: Readonly<Record<string, string | string[] | undefined>>): string[] {
  const lues = ['periode', 'ancre', ...(params.periode === 'perso' ? ['du', 'au'] : []), 'contre', ...(params.contre === 'perso' ? ['cdu', 'cau'] : []), 'mesure'];
  return lues.filter((k) => Array.isArray(params[k]) && params[k].length > 1);
}

// Le message suit le repli réel de lireChoix : une période refusée (ou répétée) replie sur les 30 derniers jours ; une date refusée garde la période choisie,
// en cours ; une comparaison ou une mesure refusée a son propre repli. Un réglage répété est nommé.
export function messageChoix(erreurs: readonly CodeChoix[], repetees: readonly string[] = []): string | null {
  if (erreurs.length === 0) return null;
  const rep = (...cles: string[]) => cles.some((k) => repetees.includes(k));
  const phrases: string[] = [];
  const periodeRepetee = rep('periode', 'du', 'au');
  if (erreurs.includes('periode_inconnue') || erreurs.includes('perso_invalide')) phrases.push('Ce choix de période n\'a pas été reconnu : les 30 derniers jours s\'affichent.');
  else if (periodeRepetee) phrases.push('La période est donnée plusieurs fois dans l\'adresse : les 30 derniers jours s\'affichent.');
  const repli30 = phrases.length > 0;
  if (!repli30 && erreurs.includes('ancre_invalide')) phrases.push('La date choisie n\'a pas été reconnue : la période en cours s\'affiche.');
  else if (!repli30 && rep('ancre')) phrases.push('La date est donnée plusieurs fois dans l\'adresse : la période en cours s\'affiche.');
  if (erreurs.includes('contre_inconnu') || erreurs.includes('contre_perso_invalide')) phrases.push('La comparaison choisie n\'a pas été reconnue : comparaison à la période d\'avant.');
  else if (rep('contre', 'cdu', 'cau')) phrases.push('La comparaison est donnée plusieurs fois dans l\'adresse : comparaison à la période d\'avant.');
  if (erreurs.includes('mesure_inconnue')) phrases.push('La mesure choisie n\'a pas été reconnue : les ventes s\'affichent.');
  else if (rep('mesure')) phrases.push('La mesure est donnée plusieurs fois dans l\'adresse : les ventes s\'affichent.');
  return phrases.length === 0 ? 'Un réglage de l\'adresse n\'a pas été reconnu.' : phrases.join(' ');
}

// ---------- écarts ----------

export type Sens = 'hausse' | 'baisse' | 'stable';
export function ecartEnMots(e: EcartMesure, genre: 'montant' | 'nombre', devise: string | null): { texte: string; sens: Sens | null } {
  switch (e.etat) {
    case 'reference_absente': return { texte: 'pas de comparaison', sens: null };
    case 'reference_incomplete': return { texte: 'comparaison impossible : période comparée incomplète', sens: null };
    case 'reference_zero': return { texte: 'rien sur la période comparée', sens: null };
    case 'devises_differentes': return { texte: 'comparaison impossible : devises différentes', sens: null };
    case 'courante_incomplete': return { texte: 'période incomplète', sens: null };
    default: break;
  }
  const absolu = e.absolu!;
  const sens: Sens = absolu > 0 ? 'hausse' : absolu < 0 ? 'baisse' : 'stable';
  if (sens === 'stable') return { texte: 'stable (aucun écart)', sens };
  const rel = pourcent(Math.abs(e.relatif!))!;
  const ampleur = genre === 'montant' ? euros(Math.abs(absolu), devise) ?? nombre(Math.abs(absolu))! : nombre(Math.abs(absolu))!;
  return { texte: `${sens === 'hausse' ? '+' : '−'}${rel} (${sens} de ${ampleur})`, sens };
}

const signe = (c: number, devise: string | null): string => `${c < 0 ? '−' : '+'}${euros(Math.abs(c), devise)}`;

export function phraseDecomposition(d: Decomposition, devise: string | null): string {
  return `Sur ${signe(d.ecartCentimes, devise)} d'écart, ${signe(d.effetCommandesCentimes, devise)} viennent du nombre de commandes (${nombre(d.commandesCourantes)} contre ${nombre(d.commandesReference)}) et ${signe(d.effetPanierCentimes, devise)} du panier moyen.`;
}

export function phraseEtatPlage(a: AgregatPlage): string | null {
  if (a.etat === 'absent') return 'Aucun chiffre enregistré sur cette période.';
  if (a.etat === 'incomplet') return a.premierJourManquant === null ? 'Chiffres incomplets : aucun total n\'est donné.' : `Chiffres incomplets : le ${jourEnMots(a.premierJourManquant)} manque, aucun total n'est donné.`;
  return null;
}

// Marge absente (§K.4) : null quand la marge s'affiche. Les montants par produit d'abord (jours calculés avant la migration 0035 : null), puis la couverture
// des coûts, dite seulement sous le seuil et arrondie vers le bas (94,6 % : 94 %). Le détail par commande (VENTES_DETAIL) n'y entre pas : ces colonnes du jour
// sont calculées depuis les lignes même quand il est coupé, comme la marge par produit.
export function phraseMarge(a: Pick<AgregatPlage, 'etat' | 'margeCentimes' | 'couvertureCout' | 'caProduitsCentimes'>): string | null {
  if (a.margeCentimes !== null) return null;
  // Plage incomplète (jour manquant) : l'agrégat est vide, le motif n'est pas « montants pas encore calculés » (relecture docs du 2026-11-16).
  if (a.etat !== 'ok') return TEXTES.margeIncomplete;
  if (a.caProduitsCentimes === null) return TEXTES.montantsProduitsAbsents.replace('.', ' : marge non affichée.');
  if (a.couvertureCout !== null && a.couvertureCout < SEUIL_COUVERTURE_COUT) return TEXTES.margeNonAffichee(Math.floor(a.couvertureCout * 100 + 1e-9) / 100);
  return 'Marge : coût d\'achat illisible sur la période, non affichée.';
}

// Avertissement de comparaison à l'an dernier : l'évolution chiffrée quand elle est mesurable, sinon la phrase sans chiffre (jamais les deux).
export const phraseCroissance = (r: number | null): string => (r === null ? TEXTES.croissanceSansChiffre : TEXTES.croissance(r));

// ---------- clientèle ----------

export const phraseClientelePartielle = (depuis: string): string => `Les commandes avant le ${jourEnMots(depuis)} ne sont pas connues en détail : les comptes de clientes ne sont pas donnés.`;

// ---------- SAV (carte de l'index) ----------

const fmtHeures = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
export const heuresEnMots = (h: number | null): string => (h === null ? 'non mesuré' : `${fmtHeures.format(Math.round(h * 10) / 10)} h`);
// Selon le mode d'envoi (§K.7) ; illisible : les deux chiffres, chacun avec ses heures, jamais additionnés.
export function phraseSavCarte(s: Pick<SortieSav, 'modeEnvoi' | 'partTraiteSeul' | 'partAuraitTraiteSeul'> & { temps: Pick<SortieSav['temps'], 'heures' | 'heuresPotentielles'> }): string {
  const seule = pourcent(s.partTraiteSeul) ?? 'aucun chiffre';
  // Ombre non calculée pour toutes les demandes de la période : « pas encore mesuré », jamais « 0 %, soit 0 h ».
  const aurait = s.partAuraitTraiteSeul === null ? TEXTES.ombreNonMesuree : pourcent(s.partAuraitTraiteSeul) ?? 'aucun chiffre';
  const potentiel = s.temps.heuresPotentielles === null ? '' : ` (${heuresEnMots(s.temps.heuresPotentielles)} potentielles)`;
  // Envoi coupé aujourd'hui, mais des demandes traitées seules sur la période (envoi ouvert alors) : les deux chiffres, jamais un seul (revue W3).
  if (s.modeEnvoi === 'coupe' && (s.partTraiteSeul ?? 0) > 0) return `Envoi automatique coupé aujourd'hui. Sur cette période : traitée seule ${seule} (${heuresEnMots(s.temps.heures)} économisées), l'aurait traitée seule ${aurait}${potentiel}.`;
  if (s.modeEnvoi === 'coupe') return s.temps.heuresPotentielles === null ? `L'aurait traitée seule : ${aurait}.` : `L'aurait traitée seule : ${aurait}, soit ${heuresEnMots(s.temps.heuresPotentielles)} qui auraient été économisées.`;
  if (s.modeEnvoi === 'ouvert') return `Traitée seule : ${seule}, soit ${heuresEnMots(s.temps.heures)} économisées.`;
  return `Mode d'envoi non lisible : traitée seule ${seule} (${heuresEnMots(s.temps.heures)} économisées), l'aurait traitée seule ${aurait}${potentiel}.`;
}

// ---------- page SAV (§K.7, sous-lot W3) ----------

const PHRASES_MODE: Record<ModeEnvoiService, string> = {
  coupe: 'L\'envoi automatique est coupé : le service n\'a répondu à aucune demande seul. Voici ce qu\'il aurait traité seul.',
  ouvert: 'Le service répond seul aux demandes simples.',
  inconnu: 'Mode d\'envoi non lisible : les deux chiffres sont montrés.',
};
// Le mode est celui d'aujourd'hui, les comptes ceux de la période : la phrase de §K.7.1 (« n'a répondu à aucune demande ») ne s'écrit que si c'est vrai
// sur la période ; sinon une variante dit les deux (dérogation au texte de la spécification, à arbitrer : revue W3, constat 1).
export const phraseEnTeteSav = (m: ModeEnvoiService, reponsesService = 0): string => (m === 'coupe' && reponsesService > 0
  ? `L'envoi automatique est coupé aujourd'hui ; sur cette période, le service a répondu à ${pluriel(reponsesService, 'demande', 'demandes')}. Voici aussi ce qu'il aurait traité seul.`
  : PHRASES_MODE[m]);

// Projection du temps récupéré : les deux chiffres, ou une seule mention avec la vraie raison de leur absence.
export type RaisonSansProjection = 'en_cours' | 'incomplete' | 'courte';
const RAISONS_PROJECTION: Record<RaisonSansProjection, string> = {
  en_cours: 'Projection : donnée quand la période sera finie.',
  incomplete: 'Projection : non donnée, la période commence avant la première demande enregistrée.',
  courte: 'Projection : donnée pour une période finie de 14 jours au moins.',
};
export function phraseProjection(parMois: number | null, parAn: number | null, raison: RaisonSansProjection | null): string {
  if (parMois !== null && parAn !== null) return `Projection : ${heuresEnMots(parMois)} par mois, ${heuresEnMots(parAn)} par an.`;
  return RAISONS_PROJECTION[raison ?? 'courte'];
}

// Projection du temps « aurait traitée seule » : sans ombre sur toute la période, la raison est l'ombre, jamais « période courte » (relecture docs du 2026-11-16).
export function phraseProjectionPotentielle(heuresPotentielles: number | null, parMois: number | null, parAn: number | null, raison: RaisonSansProjection | null): string {
  return heuresPotentielles === null ? TEXTES.projectionOmbre : phraseProjection(parMois, parAn, raison);
}

// Écart des demandes contre la période comparée : un écart nul se dit en mots (jamais « hausse de 0 % »).
export function ecartSavEnMots(ecart: number | null, ecartRelatif: number | null, referenceConnue: boolean): string {
  if (ecart === null) return referenceConnue ? 'écart non calculé' : 'pas de comparaison';
  if (ecart === 0) return 'même nombre que la période comparée';
  const t = `${ecart > 0 ? '+' : '−'}${nombre(Math.abs(ecart))} contre la période comparée`;
  return ecartRelatif === null ? t : `${t} (${ecart > 0 ? 'hausse' : 'baisse'} de ${pourcent(Math.abs(ecartRelatif))})`;
}

// Compte d'un groupe d'e-mail (index et relances) : accord au singulier, « aucune » en mots.
export function compteGroupeEnMots(total: number, abonnees: number): string {
  if (total === 0) return 'aucune cliente';
  const acceptent = abonnees === 0 ? 'aucune n\'accepte les e-mails' : `${nombre(abonnees)} ${abonnees > 1 ? 'acceptent' : 'accepte'} les e-mails`;
  return `${pluriel(total, 'cliente', 'clientes')}, ${acceptent}`;
}

// Classement exclusif de §H.1 : ce qui s'est passé (« Traitée seule ») et ce qui se serait passé (« L'aurait traitée seule ») ne s'additionnent jamais.
export const LIBELLES_TRAITEMENT: Record<Traitement, string> = {
  traite_seul: 'Traitée seule',
  service_puis_equipe: 'Réponse du service, reprise par l\'équipe',
  aurait_traite_seul: 'L\'aurait traitée seule',
  ticket_seul: 'Réclamation ouverte par le service',
  equipe: 'Traitée par l\'équipe',
  sans_reponse: 'Pas encore de réponse',
};

export const NOTES_SAV: Record<CodeNoteSav, string> = {
  delai_depuis_lecture: 'Délais comptés depuis l\'ouverture de la demande par le service, pas depuis l\'heure de réception chez Gmail.',
  envoi_coupe_aucun_traite_seul: 'L\'envoi automatique est coupé : aucune demande n\'a pu être traitée seule.',
  periode_en_cours: 'La période n\'est pas finie : les demandes des derniers jours peuvent encore recevoir une réponse.',
  historique_court: 'La période commence avant la première demande enregistrée : les comptes ne couvrent pas tous ses jours.',
  reference_absente: 'La période comparée commence avant la première demande enregistrée : ses comptes seraient partiels, pas de comparaison.',
  gmail_derniere_reponse_seulement: 'Une réponse tapée dans Gmail n\'a que la date du dernier message : elle compte dans la durée de traitement, jamais dans la première réponse.',
  rattachement_partiel: 'Certaines demandes ne citent pas de commande connue : elles ne sont liées à aucun produit.',
  temps_mesure_pas_travail: 'Ce sont des délais écoulés, pas du temps de travail : seule la base en minutes change une demande en temps récupéré.',
};

// Durée en minutes : « 12 min », « 2 h 05 », « 1 j 1 h » ; null reste null.
export function dureeEnMots(minutes: number | null): string | null {
  if (minutes === null) return null;
  const m = Math.round(minutes);
  if (m < 1) return 'moins d\'une minute';
  if (m < 60) return `${m} min`;
  if (m < 1440) { const h = Math.floor(m / 60); const r = m % 60; return r === 0 ? `${h} h` : `${h} h ${String(r).padStart(2, '0')}`; }
  const j = Math.floor(m / 1440); const h = Math.round((m % 1440) / 60);
  return h === 0 ? `${j} j` : h === 24 ? `${j + 1} j` : `${j} j ${h} h`;
}

export const phraseBaseMinutes = (minutes: number): string => `Base : ${pluriel(minutes, 'minute', 'minutes')} par demande traitée.`;

export type IssueMinutes = 'enregistre' | 'inchange' | 'refuse' | 'session' | 'erreur';
export function phraseReglageMinutes(issue: IssueMinutes, minutes: number): string {
  const base = pluriel(minutes, 'minute', 'minutes');
  switch (issue) {
    case 'enregistre': return `Réglage enregistré : ${base} par demande.`;
    case 'inchange': return `Rien n'a changé : la base était déjà de ${base} par demande.`;
    case 'refuse': return `Valeur refusée : indiquez un nombre entier de minutes, de 1 à 60. La base reste de ${base} par demande.`;
    case 'session': return 'Votre session a expiré : reconnectez-vous pour changer ce réglage.';
    default: return `Le réglage n'a pas été enregistré : réessayez dans quelques minutes. La base reste de ${base} par demande.`;
  }
}

// Demandes pour 100 commandes, une décimale (le calcul rend un rapport : 0,026 donne 2,6).
export const pour100Commandes = (t: number | null): string | null => (t === null ? null : t === 0 ? '0' : tauxPour100(t * 100));
export const phraseTauxSav = 'Demandes de la période pour 100 commandes de la même période. Une demande arrive après la commande : ce taux est un ordre de grandeur, pas un suivi commande par commande.';

// ---------- prévision ----------

const MOTIFS: Record<MotifMasque, string> = {
  moment_fort: 'Moment fort dans la période, pas encore observé dans l\'historique : pas de prévision.',
  jour_manquant: 'Un jour manque dans les dernières semaines : pas de prévision.',
  historique_court: 'Pas assez d\'historique pour prévoir.',
  mois_termine: 'Le mois est terminé : rien à prévoir.',
  devise_mixte: 'Deux devises dans les dernières semaines : pas de prévision.',
};
export const phraseMotifPrevision = (m: MotifMasque): string => MOTIFS[m];

export const METHODES_PREVISION: Record<IdMethode, string> = {
  rythme_28j: 'rythme des 4 dernières semaines', an_dernier_tendance: 'même mois l\'an dernier, corrigé de la tendance', clientele: 'clientes actives, fréquence et panier', saison: 'saisonnalité',
  moments_forts: 'rythme ordinaire actuel × effet observé des moments forts',
};
// Moments forts (Simon, 2026-11-30) : nom, effet observé et lecture en une phrase.
export const NOMS_MOMENTS: Record<IdMoment, string> = { soldes_hiver: 'Soldes d\'hiver', soldes_ete: 'Soldes d\'été', black_friday: 'Black Friday', noel: 'Noël' };
const DECIMALE = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const JOUR_COURT = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
// « 6 janv. au 2 févr. 2027 » : une plage de dates tenue sur une cellule de tableau.
export const plageCourte = (de: string, a: string): string => `${JOUR_COURT.format(new Date(`${de}T00:00:00Z`))} au ${JOUR_COURT.format(new Date(`${a}T00:00:00Z`))} ${a.slice(0, 4)}`;
export const METHODES_COURTES: Record<IdMethode, string> = {
  rythme_28j: 'rythme des 4 semaines', an_dernier_tendance: 'an dernier et tendance', clientele: 'clientèle', saison: 'saisonnalité', moments_forts: 'rythme × moments forts',
};
export const phraseErreurCourte = (e: ErreurMesuree | null): string => (e === null ? 'écart non mesuré' : `écart moyen ${pourcent(e.moyenne)} sur ${e.tests} mois`);
export const effetEnMots = (effet: number): string => `× ${DECIMALE.format(effet)}`;
export const phraseMoments = 'Un moment fort est comparé au rythme ordinaire des quatre semaines d\'avant et d\'après lui (la croissance de la boutique n\'est pas comptée comme un effet) : « × 2,0 » veut dire deux fois plus de ventes par jour. La prochaine fois est calculée avec le rythme ordinaire d\'aujourd\'hui multiplié par l\'effet moyen observé (ou par l\'effet de cette année dès trois jours lus) : la progression de la boutique est déjà dans le rythme.';
// Erreur mesurée à rebours (§F.5) ; sans mesure suffisante, aucune fourchette n'est donnée et la phrase le dit (arbitrage V S1).
// Fourchette de fin de mois : seulement si l'erreur est mesurée (arbitrage V S1 : sans mesure, « aucune fourchette n'est donnée »).
export function fourchetteFinDeMois(f: Pick<PrevisionMois, 'basseCentimes' | 'hauteCentimes' | 'erreur'>, devise: string): string | null {
  if (f.erreur === null || f.basseCentimes === null || f.hauteCentimes === null) return null;
  return `entre ${euros(f.basseCentimes, devise)} et ${euros(f.hauteCentimes, devise)}`;
}
export function phraseErreurPrevision(e: ErreurMesuree | null): string {
  if (e === null) return 'Pas assez de mois passés pour mesurer l\'erreur : aucune fourchette n\'est donnée.';
  return `En rejouant la méthode sur ${pluriel(e.tests, 'mois passé', 'mois passés')}, l'écart moyen a été de ${pourcent(e.moyenne)}.`;
}

// ---------- fraîcheur et couverture ----------

// Page encore vide (aucune mise à jour) : la phrase de fraîcheur dit déjà « jamais mis à jour » ; l'état vide dit seulement quoi faire.
export const AUCUN_CHIFFRE = 'Cliquez sur «\u00a0Actualiser\u00a0» pour remplir cette page.';

export function phraseFraicheur(majLe: Date | null, dernierJour: string | null): string {
  if (majLe === null || dernierJour === null) return 'Les chiffres n\'ont encore jamais été mis à jour.';
  return `Chiffres à jour jusqu'au ${jourEnMots(dernierJour, false)}. Dernière mise à jour ${momentEnMots(majLe)}.`;
}

export interface CouvertureTexte {
  premierJour: string | null; dernierJour: string | null; joursCalcules: number; premierJourDetail: string | null; joursSansDetail: number;
  joursManquants: number; premierTrou: string | null; joursARefaire: number;
}
export function phrasesCouverture(c: CouvertureTexte): string[] {
  const t: string[] = [];
  if (c.premierJour === null) return t;
  if (c.joursManquants > 0) t.push(`${pluriel(c.joursManquants, 'jour manque', 'jours manquent')} dans l'historique${c.premierTrou ? `, à partir du ${jourEnMots(c.premierTrou)}` : ''}.`);
  if (c.premierJourDetail === null) t.push(TEXTES.detailAbsent);
  else if (c.premierJourDetail > c.premierJour) t.push(`Le détail des commandes n'est pas lu avant le ${jourEnMots(c.premierJourDetail)}.`);
  if (c.joursARefaire > 0) t.push(`${pluriel(c.joursARefaire, 'jour récent est', 'jours récents sont')} à relire à la prochaine mise à jour.`);
  return t;
}

// ---------- bouton « Actualiser » (§K.2) ----------

// `dernierJour` : le jour lu après l'appel (D du bandeau, calculé depuis majLe par l'appelant) ; « jusqu'au jour J » (§K.2), jamais l'heure du curseur.
export function phraseActualisation(r: ResultatActualisation, maintenant: Date, dernierJour: string | null = null): string {
  switch (r.etat) {
    case 'ok': return `Mis à jour à ${heureEnMots(r.majLe ?? maintenant)}. ${pluriel(r.joursRecalcules, 'jour relu', 'jours relus')}.`;
    case 'borne': return `Mis à jour jusqu'au ${dernierJour ? jourEnMots(dernierJour, false) : 'dernier jour lu'}, il reste ${pluriel(r.joursRestants, 'jour', 'jours')} à relire (relancez).`;
    case 'trop_tot': {
      const reste = r.reessayerDansS ?? INTERVALLE_ACTUALISER_S;
      return `Déjà mis à jour il y a ${pluriel(Math.max(0, INTERVALLE_ACTUALISER_S - reste), 'seconde', 'secondes')}. Réessayez dans ${pluriel(reste, 'seconde', 'secondes')}.`;
    }
    case 'occupe': return 'Une mise à jour est déjà en cours.';
    case 'arret': return 'Le service est arrêté, rien n\'a été relu.';
    case 'non_configure': return 'La connexion à la boutique n\'est pas réglée.';
    default: return 'La mise à jour n\'a pas abouti, les chiffres d\'avant sont conservés.';
  }
}

// ---------- « À regarder » (§F.7) : un constat, son chiffre ; `titre` rend le nom du produit ou du groupe désigné par chiffres.indice ----------

const pts = (x: number | null | undefined): string => (x === null || x === undefined ? '?' : `${fmtEntier.format(Math.round(Math.abs(x) * 100))} point${Math.round(Math.abs(x) * 100) > 1 ? 's' : ''}`);
const pc = (x: number | null | undefined): string => pourcent(x === null || x === undefined ? null : Math.abs(x)) ?? '?';
export function phraseConstat(c: Constat, titre: (indice: number) => string | null, devise: string | null): string {
  const k = c.chiffres;
  const nom = (): string => { const t = k.indice === null || k.indice === undefined ? null : titre(k.indice); return t === null ? 'Un produit' : `« ${t} »`; };
  switch (c.code) {
    case 'panier_recul': return `Le panier moyen recule de ${pc(k.panierRelatif)} (${euros(k.panierCourantCentimes ?? null, devise) ?? '?'} contre ${euros(k.panierReferenceCentimes ?? null, devise) ?? '?'})${k.partRemisePoints ? `, et la part des remises monte de ${pts(k.partRemisePoints)}` : ''}.`;
    case 'remboursements_hausse': return `Les remboursements montent de ${pts(k.partRembourseePoints)} (${pc(k.partCourante)} des ventes contre ${pc(k.partReference)}).`;
    case 'produit_baisse_3_mois': return `${nom()} se vend ${pc(k.relatif)} de moins sur les trois derniers mois que l'an dernier (${nombre(k.unitesCourantes ?? null) ?? '?'} unités contre ${nombre(k.unitesReference ?? null) ?? '?'}).`;
    case 'groupe_a_relancer': return `${k.indice === null || k.indice === undefined || titre(k.indice) === null ? 'Un groupe' : `« ${titre(k.indice)} »`} : ${nombre(k.abonnees ?? null) ?? '?'} clientes acceptent les e-mails.`;
    case 'dependance_produits': return `Les cinq premiers produits font ${pc(k.part5Premiers)} des unités vendues.`;
    case 'marge_recul': return `Le taux de marge recule de ${pts(k.tauxMargePoints)} (${pc(k.tauxCourant)} contre ${pc(k.tauxReference)}).`;
    case 'clientes_perdues_hausse': return `Les clientes perdues augmentent de ${pc(k.hausse)} (${nombre(k.perduesCourantes ?? null) ?? '?'} contre ${nombre(k.perduesReference ?? null) ?? '?'}).`;
    default: return `${nom()}, n° ${k.rang ?? '?'} des ventes, n'a plus que ${nombre(k.couvertureJours === null || k.couvertureJours === undefined ? null : Math.floor(k.couvertureJours)) ?? '?'} jours de stock.`;
  }
}

// ---------- produits et fiche produit (§K.5, §K.5 bis, sous-lot W2) ----------

const signePourcent = (r: number): string => `${r < 0 ? '−' : '+'}${pourcent(Math.abs(r))}`;
const fmtUneDecimale = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 0 });

// Demandes SAV pour 100 unités : une décimale (2,6 ; 0,4) ; un taux non nul sous 0,05 n'est jamais écrit 0.
export function tauxPour100(t: number | null): string | null {
  if (t === null) return null;
  if (t > 0 && t < 0.05) return `moins de ${fmtUneDecimale.format(0.1)}`;
  return fmtUneDecimale.format(Math.round(t * 10) / 10);
}

// Équivalent textuel de la mini-courbe des 12 mois (le dernier est `moisFin`) : chaque valeur écrite, un mois non compté dit en mots.
export function tendanceEnMots(valeurs: readonly (number | null)[], moisFin: string): string {
  const [a, m] = [Number(moisFin.slice(0, 4)), Number(moisFin.slice(5, 7))];
  return valeurs.map((v, i) => {
    const k = a * 12 + (m - 1) - (valeurs.length - 1 - i);
    return `${MOIS[k % 12]} ${Math.floor(k / 12)} : ${v === null ? 'non compté' : fmtEntier.format(v)}`;
  }).join(' ; ');
}

const VERDICTS: Record<CodeVerdict, (sens: 'baisse' | 'hausse') => string> = {
  habituelle: (s) => `${s === 'baisse' ? 'Baisse' : 'Hausse'} habituelle à cette saison`,
  deja_vue: (s) => `${s === 'baisse' ? 'Baisse' : 'Hausse'} déjà vue l'an dernier`,
  non_vue: (s) => `${s === 'baisse' ? 'Baisse' : 'Hausse'} non vue l'an dernier`,
  inhabituelle: (s) => `${s === 'baisse' ? 'Baisse' : 'Hausse'} inhabituelle`,
  pas_historique: (s) => `${s === 'baisse' ? 'Baisse' : 'Hausse'}, sans historique pour comparer`,
  trop_peu: () => 'Trop peu de ventes pour juger',
  nouveau: () => 'Nouveau sur la période',
};
// Verdict saisonnier (§G.2) : l'écart est relatif à toute la boutique (la croissance de la boutique est neutralisée), écrit en mots, jamais la couleur seule.
export function libelleVerdict(v: Verdict): string {
  const base = VERDICTS[v.code](v.sens);
  if (v.code === 'trop_peu' || v.code === 'nouveau' || v.ecartRelatif === null) return base;
  return `${base} (${signePourcent(v.ecartRelatif)} par rapport à la boutique)`;
}

const STATUTS_PRODUIT: Record<string, string> = { ACTIVE: 'en vente', DRAFT: 'brouillon', ARCHIVED: 'archivé', UNLISTED: 'non listé' };
export function statutProduit(statut: string | null, surCatalogue: boolean): string {
  if (!surCatalogue) return 'retiré du catalogue';
  return statut === null ? 'statut inconnu' : (STATUTS_PRODUIT[statut.toUpperCase()] ?? 'statut inconnu');
}

export function raisonAPousser(raison: 'meilleures_ventes' | 'monte', ecartRelatif: number | null): string {
  if (raison === 'meilleures_ventes') return 'parmi les trois meilleures ventes en unités';
  return ecartRelatif === null ? 'en hausse contre la période comparée' : `en hausse de ${pourcent(ecartRelatif)} contre la période comparée`;
}

// Stock (§G.2) : la couverture vient du rythme des 30 derniers jours, seulement s'ils sont tous lus ; un stock négatif ou inconnu n'a pas de couverture.
export function phraseStock(disponible: number | null, couvertureJours: number | null, ruptureLe: string | null): string {
  if (disponible === null) return 'Stock non suivi dans la boutique.';
  if (disponible < 0) return 'Stock négatif dans la boutique (vendu au-delà du stock) : couverture non calculée.';
  if (disponible === 0) return '0 en stock : rupture.';
  if (couvertureJours === null) return `${nombre(disponible)} en stock ; couverture non calculée (les 30 derniers jours ne sont pas tous lus, ou aucune vente).`;
  return `${nombre(disponible)} en stock, environ ${pluriel(Math.round(couvertureJours), 'jour', 'jours')} au rythme des 30 derniers jours${ruptureLe ? ` (rupture probable vers le ${jourEnMots(ruptureLe)})` : ''}.`;
}

// Recommandations chiffrées (§G.2) : la phrase dit les chiffres ; un montant n'est jamais une promesse, il est étiqueté « Estimation ».
export function phraseRecommandation(r: Recommandation, devise: string | null, ruptureLe: string | null = null): { texte: string; estimation: string | null } {
  const k = r.chiffres;
  const val = euros(r.valeurCentimes, devise);
  switch (r.code) {
    case 'relancer_acheteuses':
      return {
        texte: `Relancer ${nombre(k.aRelancer ?? null) ?? '?'} acheteuses : leur dernier achat date de 0,8 à 1,5 fois le délai habituel de réachat (${pluriel(Math.round(k.delaiMedianJours ?? 0), 'jour', 'jours')}), sans nouvel achat depuis${k.tauxReachat == null ? '' : ` ; ${pourcent(k.tauxReachat)} des acheteuses rachètent`}.`,
        estimation: val === null ? null : `Estimation : ${val} de ventes si elles rachètent au même taux.`,
      };
    case 'reassort':
      return {
        texte: `Réassort à prévoir : ${pluriel(Math.round(k.couvertureJours ?? 0), 'jour', 'jours')} de stock au rythme de ${fmtUneDecimale.format(k.unitesParJour ?? 0)} unités par jour${ruptureLe ? `, rupture probable vers le ${jourEnMots(ruptureLe)}` : ''}.`,
        estimation: null,
      };
    case 'mise_en_avant':
      return {
        texte: `À mettre en avant : ventes en hausse${k.ecartRelatif == null ? '' : ` de ${pourcent(k.ecartRelatif)}`} sur la période comparée, ${k.couvertureJours == null ? 'stock non suivi' : `${pluriel(Math.round(k.couvertureJours), 'jour', 'jours')} de stock`}.`,
        estimation: null,
      };
    case 'verifier_prix':
      return {
        texte: `Vérifier le prix : taux de marge de ${pourcent(k.tauxMarge ?? null) ?? '?'} contre ${pourcent(k.tauxMargeMedian ?? null) ?? '?'} pour le produit médian, et ventes en recul.`,
        estimation: val === null ? null : `Estimation : ${val} de marge en plus au taux du produit médian.`,
      };
    default:
      return {
        texte: k.ecartRelatif == null ? 'Vérifier la fiche produit : ventes en net recul sur la période comparée.' : `Vérifier la fiche produit : ventes en recul de ${pourcent(Math.abs(k.ecartRelatif))} sur la période comparée.`,
        estimation: null,
      };
  }
}

// Détail par commande (arbitrage RGPD de la vague 2) : absent, la phrase de l'arbitrage ; partiel, la date de début et « minimums ».
export type EtatDetail = { etat: 'absent' } | { etat: 'partiel'; depuis: string } | { etat: 'complet' };
export function phraseDetail(d: EtatDetail): string | null {
  if (d.etat === 'absent') return TEXTES.detailAbsent;
  if (d.etat === 'partiel') return `Le détail des commandes n'est lu que depuis le ${jourEnMots(d.depuis)} : ces nombres sont des minimums.`;
  return null;
}

// `avant_detail` : la période finit avant le premier jour lu en détail (aucune commande à retrouver, jamais 0 demande) ; `minimumDepuis` : la période
// commence avant ce jour, les demandes rattachées sont des minimums.
export type EtatSavLie =
  | { etat: 'ok'; rattachees: number; sansRattachement: number; minimumDepuis?: string | null }
  | { etat: 'detail_absent' } | { etat: 'avant_detail'; depuis: string } | { etat: 'indisponible' };
export function phraseSavLie(s: EtatSavLie): string {
  if (s.etat === 'detail_absent') return TEXTES.detailAbsent;
  if (s.etat === 'avant_detail') return `Le détail des commandes n'est lu qu'à partir du ${jourEnMots(s.depuis)} : les demandes SAV de cette période ne peuvent pas être liées à un produit.`;
  if (s.etat === 'indisponible') return 'Demandes SAV non rattachables pour le moment : réessayez dans quelques minutes.';
  const total = s.rattachees + s.sansRattachement;
  const minimum = s.minimumDepuis ? ` Le détail des commandes n'est lu qu'à partir du ${jourEnMots(s.minimumDepuis)} : ces nombres sont des minimums.` : '';
  if (total === 0) return `Aucune demande SAV sur la période.${minimum}`;
  return `${nombre(s.rattachees)} ${s.rattachees > 1 ? 'demandes' : 'demande'} sur ${nombre(total)} de la période ${s.rattachees > 1 ? 'ont' : 'a'} un numéro de commande retrouvé (${pourcent(s.rattachees / total)}).${minimum}`;
}

// ---------- clientèle (§K.6, §G.3) ----------

export const DEFINITIONS_CLIENTELE = {
  acquises: 'Nouvelles clientes : leur première commande connue tombe dans le mois.',
  sorties: 'Sorties : actives le mois d\'avant, sans commande depuis plus de 12 mois à la fin du mois.',
  reactivees: 'Revenues : sans commande depuis plus de 12 mois, elles ont recommandé dans le mois.',
  actives12: 'Actives : au moins une commande dans les 12 derniers mois, à la fin du mois.',
  perdues: 'Perdues : ont déjà commandé, mais plus depuis plus de 12 mois, à la fin du mois.',
  solde: 'Solde : nouvelles et revenues, moins les sorties ; il dit si la clientèle active grandit.',
} as const;

// Valeur d'un compte de clientèle : un mois en cours n'a ni sortie ni solde calculés, une perte n'existe qu'après 12 mois d'historique (jamais 0 pour inconnu).
export function valeurClientele(champ: 'sorties' | 'perdues' | 'solde', m: { sorties: number; perdues: number | null; solde: number; enCours: boolean }): string {
  if (m.enCours && champ !== 'perdues') return 'à la fin du mois';
  if (champ === 'perdues') return m.perdues === null ? (m.enCours ? 'à la fin du mois' : 'pas encore 12 mois d\'historique') : nombre(m.perdues)!;
  if (champ === 'solde') return m.solde === 0 ? '0' : `${m.solde > 0 ? '+' : '−'}${nombre(Math.abs(m.solde))}`;
  return nombre(m.sorties)!;
}

// ---------- textes fixes ----------

export const TEXTES = {
  projectionOmbre: 'Projection : pas encore mesurée sur toute la période (le service ne simule ses réponses que depuis peu).',
  margeIncomplete: 'Marge : chiffres incomplets sur la période, non affichée.',
  ombreNonMesuree: 'pas encore mesuré sur toute la période (le service ne simule ses réponses que depuis peu)',
  montantsProduitsAbsents: 'Les montants par produit de cette période ne sont pas encore calculés.',
  detailAbsent: 'Analyse des clientes en attente de validation par Brow.X : seules les ventes par jour et par produit sont calculées.',
  provisoire: 'provisoire',
  provisoireExplication: 'Le mois dernier et ceux d\'avant sont provisoires tant que les remboursements peuvent encore arriver.',
  croissance: (r: number): string => `Sur 12 mois, la boutique a évolué de ${r >= 0 ? '+' : '−'}${pourcent(Math.abs(r))} : l'an dernier est un repère à prendre avec prudence.`,
  croissanceSansChiffre: 'Sur 12 mois, l\'évolution de la boutique n\'est pas encore mesurable : l\'an dernier est un repère à prendre avec prudence.',
  margeAvertissement: 'Marge calculée avec le coût d\'aujourd\'hui, appliqué aux ventes passées.',
  produitsIncomplets: 'Un jour manque dans la période choisie ou dans la comparaison : unités et ventes sont des minimums, les écarts et le verdict saisonnier ne sont pas calculés.',
  margeNonAffichee: (couverture: number): string => `Marge : coût connu pour ${pourcent(couverture)} des ventes, non affichée.`,
  sessionExpiree: 'Votre session a expiré : reconnectez-vous pour mettre à jour.',
  rienARegarder: 'Rien d\'inhabituel sur cette période.',
  horsTaxeEstime: 'estimé',
  apportNonMesure: 'apport estimé, non mesuré',
  sansFourchette: 'à la fin du mois, sans fourchette : erreur pas encore mesurée',
  delaisNote: 'depuis l\'ouverture de la demande par le service, pas depuis l\'heure de réception chez Gmail',
  sourceIllisible: 'Chiffres illisibles pour le moment : réessayez dans quelques minutes.',
  verdictNonApplicable: 'Verdict saisonnier disponible pour un mois, un trimestre ou un semestre comparés à la période d\'avant.',
  produitRemplace: 'Un produit remplacé par une nouvelle fiche peut apparaître comme une baisse inhabituelle.',
  estimation: 'estimation',
} as const;
