// Extraction anonymisée des fils Gmail (mesure M1, lecture seule).
// Usage : node eval/extract.ts --days 90   (variables SAV_MAILBOX, GOOGLE_* lues dans process.env)
// N'affiche que des compteurs. Code de sortie : 0 ok, 1 erreur, 2 fuite détectée ; le script l'imprime lui-même
// en dernière ligne (« code de sortie : N ») pour ne pas dépendre de PIPESTATUS.
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessToken, ErreurGmail, getThread, listLabels, listThreadIds } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import type { ModeFilet } from '../core/anonymize.ts';
import { anonymiserPrecis, appliquerFilet, collectNames, normaliserEspaces, plier, stripQuoted, stripSignature } from '../core/anonymize.ts';
import { ajouter, CATEGORIES, compteursVides, scan } from '../core/leak-check.ts';
import type { Compteurs } from '../core/leak-check.ts';
import type { Exclusion, ExtractionSummary, Source, ThreadRecord } from '../core/types.ts';
import { numeroBoucheTrou } from '../core/faits.ts';
import { diagnostiquer, resumeDiagnostic } from './diagnostic.ts';
import type { Diagnostic, EntreeDiagnostic, PropreAdresse, TextesAvantFilet } from './diagnostic.ts';

// ---------- formulaire Shopify ----------

// E-mail, téléphone et indicatif de pays du corps (lot « faits de la demande », 2026-11-23) : en mémoire seulement, jamais journalisés ni stockés
// (core/faits.ts n'en garde que la source ; jobs/identite.ts les cherche dans Shopify). N° bouche-trou : core/faits.ts numeroBoucheTrou.
export interface Formulaire {
  nom: string | null;
  categorie: string | null;
  commande: string | null;
  message: string;
  email: string | null;
  telephone: string | null;
  pays: string | null;
}


const CHAMPS: Array<[string, RegExp]> = [
  ['pays', /^(indicatif|prefisso|codigo de pais|country code|prefijo)/],
  ['nom', /^(nom|nome|nombre|name|cognome|apellido)$/],
  // Champ du formulaire vu dans le courrier réel (rejeu ref33, 2 fils) : connu, valeur jamais lue ni rendue (ni nom, ni texte du message).
  ['entreprise', /^(nom de l'entreprise|nom de l’entreprise|nom de votre entreprise|raison sociale|societe|company name|company|nome dell'azienda|azienda|nombre de la empresa|empresa)$/],
  ['email', /^(e-?mail|email|correo|indirizzo email|correo electronico)/],
  ['telephone', /^(tel|phone|telefono|telefon|numero de telephone)/],
  ['commande', /^(numero de commande|numero d'ordine|numero de pedido|order number|order)/],
  ['categorie', /^(quel est le sujet|sujet|qual e l'argomento|qual e l'oggetto|cual es el asunto|cual es el motivo|what is the subject|what is your request about|subject)/],
  ['message', /^(message|messaggio|mensaje|comment|comentario|commento|body|corps)$/],
];

function champDeLibelle(libelle: string): string | null {
  const n = plier(libelle).replace(/[#?*¿¡]/g, '').replace(/\s+/g, ' ').trim();
  return CHAMPS.find(([, re]) => re.test(n))?.[0] ?? null;
}

// Retourne null si le corps n'a pas la forme d'un formulaire (au moins e-mail et message).
export function parserFormulaire(corps: string): Formulaire | null {
  const valeurs: Record<string, string[]> = {};
  let courant: string | null = null;
  for (const ligne of corps.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^\s*([^:\n]{1,60}):\s*(.*)$/.exec(ligne);
    const champ = m ? champDeLibelle(m[1]) : null;
    if (m && champ && courant !== 'message') {
      courant = champ;
      valeurs[champ] = m[2] ? [m[2]] : [];
    } else if (courant) valeurs[courant].push(ligne);
  }
  if (!valeurs.email || !valeurs.message) return null;
  const val = (k: string): string => (valeurs[k] ?? []).join('\n').trim();
  return {
    nom: val('nom') || null, categorie: val('categorie') || null, commande: val('commande') || null, message: val('message'),
    email: val('email') || null, telephone: val('telephone') || null, pays: val('pays') || null,
  };
}

// ---------- classement des exclusions ----------

const DOMAINES_NOTIFICATION = [
  'shopify.com', 'shopifyemail.com', 'myshopify.com', 'colisprive.com', 'mondialrelay.fr', 'mondialrelay.com', 'ups.com',
  'dhl.com', 'dhl.de', 'gls-group.com', 'gls-group.eu', 'gls-france.com', 'dpd.com', 'dpd.fr', 'chronopost.fr',
  'laposte.fr', 'colissimo.fr', 'fedex.com', 'tnt.com', 'paypal.com', 'stripe.com', 'google.com', 'facebook.com',
  'facebookmail.com', 'meta.com', 'linkedin.com', 'amazon.com', 'amazon.fr', 'ebay.com', 'klarna.com', 'alma.eu',
  'sumup.com', 'zendesk.com', 'hubspot.com', 'mailchimp.com', 'sendinblue.com', 'brevo.com', 'klaviyo.com',
  'notion.so', 'github.com', 'vercel.com', 'anthropic.com', 'tiktok.com',
];
const EXPEDITEUR_AUTOMATIQUE = /^(no-?reply|noreply|do-?not-?reply|notifications?|alerts?|mailer|bounce|bounces)([+._-].*)?@/i;
const OBJET_REPONSE_AUTO =
  /(r[ée]ponse automatique|automatic reply|auto-?reply|out of office|absence du bureau|absent du bureau|risposta automatica|respuesta autom[aá]tica|abwesenheitsnotiz|autoreply)/i;
const OBJET_REBOND =
  /(delivery status notification|undeliverable|mail delivery (failed|subsystem)|failure notice|returned mail|non remis|impossible de remettre|delivery has failed)/i;
const OBJET_FORMULAIRE = /(nouveau message de client|new customer message|nuovo messaggio|nuevo mensaje)/i;

const domaine = (adresse: string): string => adresse.slice(adresse.lastIndexOf('@') + 1);
const duDomaine = (adresse: string, d: string): boolean => domaine(adresse) === d || domaine(adresse).endsWith(`.${d}`);

export const estRebond = (m: MessageGmail): boolean =>
  /^(mailer-daemon|postmaster)@/.test(m.de.adresse) || /^(mailer-daemon|postmaster)$/i.test(m.de.nom) ||
  OBJET_REBOND.test(m.objet);

export function estReponseAutomatique(m: MessageGmail): boolean {
  const e = m.entetes;
  const auto = e['auto-submitted'];
  return (
    (auto !== undefined && auto.trim().toLowerCase() !== 'no') ||
    e['x-autoreply'] !== undefined ||
    e['x-autorespond'] !== undefined ||
    /auto[_-]?reply/i.test(e.precedence ?? '') ||
    OBJET_REPONSE_AUTO.test(m.objet)
  );
}

// Formulaire de contact : l'e-mail de Shopify, ou le message déposé par l'application quand la cliente joint des photos (signé,
// connectors/gmail-formulaire.ts ; même objet, même corps).
export const estFormulaire = (m: MessageGmail): boolean =>
  (duDomaine(m.de.adresse, 'shopify.com') || m.formulaireSigne === true) && OBJET_FORMULAIRE.test(m.objet);

// Cause d'exclusion du premier message externe, sans regarder le texte.
export function exclusionDuMessage(m: MessageGmail): Exclusion | null {
  if (estRebond(m)) return 'rebond';
  if (estFormulaire(m)) return null;
  if (estReponseAutomatique(m)) return 'reponse_automatique';
  if (domaine(m.de.adresse).includes('futurlog')) return 'futurlog';
  // Invitation d'agenda (partie text/calendar, pièces .ics seulement, connectors/gmail.ts) : pas une demande, ni réponse ni exception (docs/routage.md R11 g).
  if (DOMAINES_NOTIFICATION.some((d) => duDomaine(m.de.adresse, d)) || EXPEDITEUR_AUTOMATIQUE.test(m.de.adresse) || m.invitationAgenda === true) {
    return 'notification';
  }
  if (m.entetes['list-unsubscribe'] !== undefined || /^(bulk|list|junk)$/i.test(m.entetes.precedence ?? '')) {
    return 'liste_diffusion';
  }
  return null;
}

// ---------- construction d'un enregistrement ----------

export interface Contexte {
  boite: string;
  libelles: Map<string, string>;
}

export interface MetaPropreAdresse {
  replyToExterne: boolean;   // un message du fil a un Reply-To qui n'est pas la boîte SAV
  formulaire: boolean;       // un message du fil vient de shopify.com ou porte l'objet de formulaire
}

export type Resultat =
  | { type: 'garde'; record: ThreadRecord; noms: string[]; avant: TextesAvantFilet }
  | { type: 'exclu'; raison: Exclusion; propre?: MetaPropreAdresse; erreur?: string };

export const hacherId = (id: string): string => createHash('sha256').update(id).digest('hex').slice(0, 16);

const nettoyerTexte = (brut: string): string => stripSignature(stripQuoted(normaliserEspaces(brut)));

export function construireFil(fil: FilGmail, ctx: Contexte): Resultat {
  const boite = ctx.boite.toLowerCase();
  const messages = fil.messages;
  if (messages.length === 0) return { type: 'exclu', raison: 'autre' };
  const estNous = (m: MessageGmail): boolean => m.de.adresse === boite;
  const externes = messages.filter((m) => !estNous(m));
  if (externes.length === 0) {
    const propre: MetaPropreAdresse = {
      replyToExterne: messages.some((m) => !!m.repondreA && m.repondreA.adresse !== boite),
      formulaire: messages.some((m) => duDomaine(m.de.adresse, 'shopify.com') || OBJET_FORMULAIRE.test(m.objet)),
    };
    return { type: 'exclu', raison: 'propre_adresse', propre };
  }

  const premier = externes[0];
  const raison = exclusionDuMessage(premier);
  if (raison) return { type: 'exclu', raison };

  const formulaire = estFormulaire(premier) ? parserFormulaire(premier.texte) : null;
  // Formulaire reconnu mais illisible : on n'en garde jamais le corps entier (nom du client non isolé).
  if (!formulaire && estFormulaire(premier)) return { type: 'exclu', raison: 'autre' };
  const brut = normaliserEspaces(formulaire ? formulaire.message : premier.texte);
  const texteClient = nettoyerTexte(brut);
  if (!texteClient) return { type: 'exclu', raison: 'sans_texte' };

  const nous = messages.filter(estNous);
  const nomsAffiches = [
    formulaire ? null : premier.de.nom,
    premier.repondreA?.nom,
    ...externes.slice(1).map((m) => m.de.nom),
    ...nous.flatMap((m) => m.a.map((a) => a.nom)),
  ];
  const noms = collectNames({ from: nomsAffiches, formNom: formulaire?.nom, texte: brut });

  // Deux temps : étapes précises (avant), puis filet (après). Le filet de noms et de fin de message ne vaut que pour
  // le texte libre ; objet, libellés et catégorie reçoivent le masquage d'identifiants seulement (comme scanner()).
  const deuxTemps = (t: string, libre: ModeFilet, max = Infinity): { avant: string; apres: string } => {
    const avant = anonymiserPrecis(t, noms).slice(0, max);
    return { avant, apres: appliquerFilet(avant, libre).texte };
  };
  const reponses = nous.map((m) => deuxTemps(nettoyerTexte(m.texte), true)).filter((r) => r.apres !== '');
  const libelles = [...new Set(messages.flatMap((m) => m.labelIds).map((id) => ctx.libelles.get(id)).filter((n): n is string => !!n))]
    .sort()
    .map((n) => deuxTemps(n, 'court'));
  const categorie = formulaire?.categorie ? deuxTemps(formulaire.categorie, 'court', 120) : null;
  const objet = formulaire ? null : deuxTemps(normaliserEspaces(premier.objet), 'court', 200);
  const client = deuxTemps(texteClient, true);
  const source: Source = formulaire ? 'formulaire' : 'email';

  const record: ThreadRecord = {
    id: hacherId(fil.id),
    date: new Date(premier.date).toISOString(),
    source,
    formCategory: categorie ? categorie.apres : null,
    subject: objet ? objet.apres : '',
    orderInField: !!formulaire?.commande && /\d{4,6}/.test(formulaire.commande) && !numeroBoucheTrou(formulaire.commande),
    labels: libelles.map((l) => l.apres),
    customerText: client.apres,
    followUps: externes.slice(1).filter((m) => !estRebond(m) && !estReponseAutomatique(m)).length,
    teamReplies: reponses.map((r) => r.apres),
    hasAttachments: messages.some((m) => m.piecesJointes),
    messageCount: messages.length,
  };
  const avant: TextesAvantFilet = {
    customerText: client.avant,
    teamReplies: reponses.map((r) => r.avant),
    subject: objet ? objet.avant : '',
    labels: libelles.map((l) => l.avant),
    formCategory: categorie ? categorie.avant : null,
  };
  return { type: 'garde', record, noms, avant };
}

export function scanner(record: ThreadRecord, noms: string[]): Compteurs {
  const total = compteursVides();
  for (const t of [record.customerText, ...record.teamReplies]) ajouter(total, scan(t, noms));
  for (const t of [...record.labels, record.formCategory ?? '']) ajouter(total, scan(t, noms, 'court'));
  ajouter(total, scan(record.subject, noms, 'court'));
  return total;
}

// ---------- exécution ----------

export async function mapLimite<T, R>(items: T[], limite: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const sortie = new Array<R>(items.length);
  let prochain = 0;
  const travailleur = async (): Promise<void> => {
    while (prochain < items.length) {
      const i = prochain++;
      sortie[i] = await f(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, travailleur));
  return sortie;
}

export const exclusionsVides = (): Record<Exclusion, number> => ({
  reponse_automatique: 0, rebond: 0, propre_adresse: 0, futurlog: 0, notification: 0, liste_diffusion: 0, sans_texte: 0,
  erreur_lecture: 0, autre: 0,
});

export interface Extraction {
  records: ThreadRecord[];
  summary: ExtractionSummary;
  diagnostic: Diagnostic;
}

export function agreger(resultats: Resultat[], jours: number): Extraction {
  const excluded = exclusionsVides();
  const leaks = compteursVides();
  const readErrors: Record<string, number> = {};
  const records: ThreadRecord[] = [];
  const entrees: EntreeDiagnostic[] = [];
  const propre: PropreAdresse = { total: 0, replyToExterne: 0, shopifyOuFormulaire: 0 };
  for (const r of resultats) {
    if (r.type === 'exclu') {
      excluded[r.raison]++;
      if (r.raison === 'erreur_lecture') readErrors[r.erreur ?? 'erreur:inconnue'] = (readErrors[r.erreur ?? 'erreur:inconnue'] ?? 0) + 1;
      if (r.raison === 'propre_adresse') {
        propre.total++;
        if (r.propre?.replyToExterne) propre.replyToExterne++;
        if (r.propre?.formulaire) propre.shopifyOuFormulaire++;
      }
    } else {
      records.push(r.record);
      entrees.push({ source: r.record.source, noms: r.noms, avant: r.avant });
      ajouter(leaks, scanner(r.record, r.noms));
    }
  }
  return {
    records,
    summary: { days: jours, threadsSeen: resultats.length, kept: records.length, excluded, leaks: { ...leaks }, readErrors },
    diagnostic: diagnostiquer(entrees, propre),
  };
}

// ---------- lecture des fils : erreurs classées, deuxième passe séquentielle ----------

const CODE_SUR = /^[A-Za-z_]{1,40}$/;

// Clé d'histogramme « statut:code » : un entier et un code court filtré, jamais de texte libre.
export function cleErreurLecture(e: unknown): string {
  if (e instanceof ErreurGmail) {
    const statut = Number.isInteger(e.statut) && e.statut >= 0 && e.statut < 1000 ? String(e.statut) : 'erreur';
    return `${statut}:${CODE_SUR.test(e.code) ? e.code : 'inconnue'}`;
  }
  return 'erreur:interne';
}

// Lecture d'un fil : toute erreur devient une exclusion « erreur_lecture » portant une clé « statut:code » sûre.
export async function lireUnFil(
  id: string, obtenirJeton: () => Promise<string>, ctx: Contexte, journalErreur: (m: string) => void = console.error,
): Promise<Resultat> {
  try {
    return construireFil(await getThread(await obtenirJeton(), id), ctx);
  } catch (e) {
    const cle = cleErreurLecture(e);
    journalErreur(`échec de lecture d'un fil (${cle.replace(':', ' ')})`);
    return { type: 'exclu', raison: 'erreur_lecture', erreur: cle };
  }
}

export const attendre = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface OptionsLecture {
  concurrence?: number; // 3 par défaut
  pauseMs?: number;     // pause avant la seconde passe, 30 s par défaut
  journal?: (ligne: string) => void;
}

export interface BilanLecture {
  resultats: Resultat[];
  echecsPremierePasse: number;
  relus: number;
}

const enEchec = (r: Resultat): boolean => r.type === 'exclu' && r.raison === 'erreur_lecture';

// Première passe en parallèle limité ; seconde passe séquentielle, après une pause, sur les seuls fils en échec.
export async function lireTousLesFils(
  ids: string[], lireUn: (id: string) => Promise<Resultat>, options: OptionsLecture = {},
): Promise<BilanLecture> {
  const { concurrence = 3, pauseMs = 30_000, journal = () => {} } = options;
  const resultats = await mapLimite(ids, concurrence, lireUn);
  const echecs = ids.map((_id, i) => i).filter((i) => enEchec(resultats[i]));
  let relus = 0;
  if (echecs.length > 0) {
    journal(`seconde passe : ${echecs.length} fils en échec, pause de ${Math.round(pauseMs / 1000)} s puis relecture séquentielle`);
    await attendre(pauseMs);
    for (const i of echecs) {
      resultats[i] = await lireUn(ids[i]);
      if (!enEchec(resultats[i])) relus++;
    }
    journal(`seconde passe : ${relus} fils relus avec succès, ${echecs.length - relus} toujours en échec`);
  }
  return { resultats, echecsPremierePasse: echecs.length, relus };
}

const AIDE = `Usage : node --env-file=.env eval/extract.ts --days 90 [--out dossier] [--pause-ms 30000]
Extraction anonymisée des fils Gmail (mesure M1, lecture seule). N'affiche que des compteurs.
Écrit summary.json, diagnostic.json et, sans fuite, threads.jsonl. Code de sortie : 0 ok, 1 erreur, 2 fuite détectée
(le script imprime « code de sortie : N » en dernière ligne). --help n'a aucun effet de bord.`;

function lireArguments(argv: string[]): { jours: number; sortie: string; pauseMs: number } {
  const i = argv.indexOf('--days');
  const jours = i >= 0 ? Number(argv[i + 1]) : 90;
  if (!Number.isInteger(jours) || jours < 1 || jours > 3650) throw new Error('--days doit être un entier entre 1 et 3650');
  const o = argv.indexOf('--out');
  const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
  const p = argv.indexOf('--pause-ms');
  const pauseMs = p >= 0 ? Number(argv[p + 1]) : 30_000;
  if (!Number.isInteger(pauseMs) || pauseMs < 0 || pauseMs > 600_000) throw new Error('--pause-ms doit être un entier entre 0 et 600000');
  return { jours, sortie: o >= 0 ? argv[o + 1] : join(racine, 'data', 'm1'), pauseMs };
}

async function main(): Promise<number> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(AIDE);
    return 0;
  }
  const { jours, sortie, pauseMs } = lireArguments(process.argv.slice(2));
  const env = process.env;
  const manquantes = ['SAV_MAILBOX', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'].filter((k) => !env[k]);
  if (manquantes.length) {
    console.error(`Variables manquantes : ${manquantes.join(', ')}`);
    return 1;
  }

  let jeton = '';
  let obtenu = 0;
  const obtenirJeton = async (): Promise<string> => {
    if (!jeton || Date.now() - obtenu > 40 * 60_000) {
      jeton = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
      obtenu = Date.now();
    }
    return jeton;
  };

  const depuis = Math.floor(Date.now() / 1000) - jours * 86400;
  const ids = await listThreadIds(await obtenirJeton(), `after:${depuis} -in:drafts -in:spam -in:trash`);
  console.log(`fils listés : ${ids.length}`);
  const libelles = await listLabels(await obtenirJeton());
  const ctx: Contexte = { boite: env.SAV_MAILBOX!, libelles };

  let faits = 0;
  const lireUn = async (id: string): Promise<Resultat> => {
    try {
      return await lireUnFil(id, obtenirJeton, ctx);
    } finally {
      if (++faits % 100 === 0) console.log(`traités : ${faits}/${ids.length}`);
    }
  };
  const { resultats } = await lireTousLesFils(ids, lireUn, { concurrence: 3, pauseMs, journal: (l) => console.log(l) });

  const { records, summary, diagnostic } = agreger(resultats, jours);
  mkdirSync(sortie, { recursive: true });
  writeFileSync(join(sortie, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(sortie, 'diagnostic.json'), `${JSON.stringify(diagnostic, null, 2)}\n`);
  const fichier = join(sortie, 'threads.jsonl');
  rmSync(fichier, { force: true });

  const fuites = CATEGORIES.reduce((s, k) => s + (summary.leaks[k] ?? 0), 0);
  console.log(`conservés : ${summary.kept}, exclusions : ${JSON.stringify(summary.excluded)}`);
  console.log(`erreurs de lecture : ${JSON.stringify(summary.readErrors)}`);
  console.log(`contrôle de fuite : ${JSON.stringify(summary.leaks)}`);
  for (const l of resumeDiagnostic(diagnostic)) console.log(l);
  if (fuites > 0) {
    console.error('Fuite détectée : threads.jsonl non écrit.');
    return 2;
  }
  writeFileSync(fichier, records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : ''));
  return 0;
}

if (import.meta.main) {
  main().then(
    (code) => {
      console.log(`code de sortie : ${code}`);
      process.exitCode = code;
    },
    (e: unknown) => {
      console.error(`Erreur : ${(e as Error).message}`);
      console.log('code de sortie : 1');
      process.exitCode = 1;
    },
  );
}
