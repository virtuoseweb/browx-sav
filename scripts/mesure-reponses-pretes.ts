// REPONSE-PRETE-1219 : mesure des gestes conseillés par la réponse prête (core/reponse-prete.ts) contre les gestes que l'équipe a réellement faits, lus par
// le juge (concordances.gestes_equipe). Pour chaque réponse de l'équipe jugée, la conversation gardée (fils_gardes) est COUPÉE AVANT cette réponse, les
// échanges avec Futurlog sont ceux écrits avant elle, et le brouillon est préparé comme le ferait le passage (réponses types, base validée).
// ETAT-COMMANDE-1219 : les faits de la commande sont relus dans Shopify (lecture seule) et ramenés À LA DATE du message (core/faits-a-la-date.ts) : commande
// du fil, sinon la seule commande récente à l'adresse de l'expéditrice ; un fait né après le message (annulation, remboursement, livraison) n'y est pas.
// L'état Futurlog est reconstruit des dates Shopify (créée, expédiée, livrée) : même échelle que le passage, sans les états intermédiaires.
// Aucune écriture en base, aucun envoi : des appels à Claude (coût affiché à la fin) et des comptes. La sortie facultative (--sortie) garde, par réponse,
// les codes et le brouillon filtré (variables gardées, ni nom, ni lien, ni numéro) : fichier local, jamais suivi par git.
// Usage : node scripts/mesure-reponses-pretes.ts [--jours 8] [--max 150] [--sortie chemin.jsonl]   (DATABASE_URL et ANTHROPIC_API_KEY dans l'environnement)
import { writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { stripQuoted } from '../core/anonymize.ts';
import { blocBaseValidee } from '../core/base-validee.ts';
import { construireFaits } from '../core/enquete.ts';
import type { ClientEnquete, ExpeditionConnue } from '../core/enquete.ts';
import { juger } from '../core/juge-concordance.ts';
import { commandeALaDate } from '../core/faits-a-la-date.ts';
import { commandeParNom, commandesDuClient, obtenirJeton } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { hacherId } from '../eval/extract.ts';
import { coutUsd } from '../core/prix-claude.ts';
import { GESTES_CONSEILLES, MODELE_REPONSE_PRETE, blocPratique, blocReponsesTypes, etatCommandeDesFaits, motsPermis, preparerReponse } from '../core/reponse-prete.ts';
import type { EchangeFuturlog, GesteConseille, MessageConversation } from '../core/reponse-prete.ts';
import { fichesValidees, titresProduits } from '../store/connaissance.ts';
import { ouvrir } from '../store/db.ts';
import { lireFilsGardes } from '../store/fils-gardes.ts';
import { pratiqueEquipe, reponsesTypesActives } from '../store/reponses-pretes.ts';

const arg = (nom: string): string | null => { const i = process.argv.indexOf(nom); return i >= 0 ? process.argv[i + 1] ?? null : null; };
const jours = Number(arg('--jours') ?? 8);
const max = Number(arg('--max') ?? 150);
const sortie = arg('--sortie');
const boite = (process.env.SAV_MAILBOX ?? '').trim().toLowerCase();
if (boite === '') throw new Error('SAV_MAILBOX absent');
const cle = (process.env.ANTHROPIC_API_KEY ?? '').trim();
if (cle === '') throw new Error('ANTHROPIC_API_KEY absente');

const GESTE_EQUIPE: Readonly<Record<string, GesteConseille>> = {
  ticket_transporteur: 'ticket_transporteur', remboursement_fait: 'remboursement', remboursement_annonce: 'remboursement', annulation: 'annulation',
  modification_adresse: 'modification_adresse', renvoi: 'renvoi', geste_commercial: 'geste_commercial', facture: 'facture',
};

const base = ouvrir(process.env.DATABASE_URL!);
const { sql, db } = base;
await sql`set default_transaction_read_only = on`;
type Ligne = {
  fil_id: string; rang: number; reponse_equipe_gmail_id: string | null; reponse_equipe_le: Date | null; gestes: string[] | null;
  processus: string | null; traitee: string | null; theme: string | null; substantielle: boolean | null;
  faits: string[] | null; motif: string | null; intention: string | null; numero: string | null;
};
const lignes = await sql<Ligne[]>`
  select distinct on (s.fil_id, s.rang) s.fil_id, s.rang, s.reponse_equipe_gmail_id, s.reponse_equipe_le, co.gestes_equipe as gestes,
    co.processus_equipe as processus, co.intention_traitee as traitee, co.theme, co.substantielle,
    s.faits_redaction as faits, s.motif, s.intention_a as intention, s.numero_retenu as numero
  from concordances co join simulations s on s.id = co.simulation_id
  where co.reponse_equipe_le > now() - make_interval(days => ${jours}) and s.reponse_equipe_gmail_id is not null
  order by s.fil_id, s.rang, co.juge_le desc, s.calcule_le desc`;
const numeros = new Map<string, Set<string>>();
for (const l of await sql<{ fil_id: string; numero: string }[]>`select distinct fil_id, numero_retenu as numero from simulations where numero_retenu is not null and fil_id = any(${[...new Set(lignes.map((l) => l.fil_id))]})`) {
  numeros.set(l.fil_id, (numeros.get(l.fil_id) ?? new Set()).add(l.numero));
}
const gardes = await lireFilsGardes(db, [...new Set(lignes.map((l) => l.fil_id))]);
const types = blocReponsesTypes(await reponsesTypesActives(db));
const fiches = blocBaseValidee(await fichesValidees(db));
// Pratique de l'équipe : apprise sur les réponses ANTÉRIEURES à la fenêtre mesurée (jamais sur celles qu'on rejoue).
const pratiqueLue = await pratiqueEquipe(db, new Date(Date.now() - jours * 86_400_000));
const pratique = blocPratique(pratiqueLue);
const permis = motsPermis([types?.texte ?? '', fiches?.texte ?? '', ...(await titresProduits(db)).map((p) => p.titre)]);
console.log(`réponses de l'équipe à rejouer : ${lignes.length} (plafond ${max}) ; réponses types lues : ${types?.codes.length ?? 0} ; fiches validées : ${fiches?.ids.length ?? 0} ; pratique : ${pratiqueLue.reduce((n, g) => n + g.reponses, 0)} réponses antérieures en ${pratiqueLue.length} situations ; mots permis : ${permis.size}`);

const client = new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
const e = process.env;
const shopify = { handle: e.SHOPIFY_STORE_HANDLE!, clientId: e.SHOPIFY_CLIENT_ID!, clientSecret: e.SHOPIFY_CLIENT_SECRET!, version: e.SHOPIFY_API_VERSION! } as never;
const { jeton } = await obtenirJeton(shopify);
const lectures: Record<string, number> = {};
// Faits de la commande à la date `t` du message : ceux que le passage aurait construits (core/enquete.ts construireFaits), en codes seuls.
async function faitsDeCommande(l: Ligne, adresse: string, t: Date): Promise<string[]> {
  const lu = (k: string): void => { lectures[k] = (lectures[k] ?? 0) + 1; };
  const decision = { motif: l.motif ?? 'sans_objet', intention: l.intention };
  const sans = (parEmail?: 'plusieurs' | 'aucune'): string[] => construireFaits({ decision, shopify: null, futurlog: null, tickets: [], mails: [], ...(parEmail === undefined ? {} : { parEmail }) }).map((f) => f.id);
  let c: CommandeShopify | null = null;
  let parEmail: 'seule' | undefined;
  try {
    const duFil = [...(numeros.get(l.fil_id) ?? [])];
    if (duFil.length === 1) { c = await commandeParNom(shopify, jeton, duFil[0]!); lu(c === null ? 'numero_introuvable' : 'numero'); }
    else if (duFil.length > 1) { lu('plusieurs_numeros'); return sans(); }
    else {
      const trouvees = (await commandesDuClient(shopify, jeton, adresse, t)).filter((x) => Date.parse(x.creeeLe) <= t.getTime());
      lu(`email_${trouvees.length === 1 ? 'seule' : trouvees.length === 0 ? 'aucune' : 'plusieurs'}`);
      if (trouvees.length !== 1) return sans(trouvees.length === 0 ? 'aucune' : 'plusieurs');
      c = trouvees[0]!;
      parEmail = 'seule';
    }
  } catch { lu('echec'); return sans(); }
  const x = c === null ? null : commandeALaDate(c, t).commande;
  if (x === null) return sans();
  const parties = (x.expeditionsCreeesLe ?? []).filter((p) => !p.annulee && Date.parse(p.creeeLe) <= t.getTime()).map((p) => p.creeeLe).sort();
  const livree = x.livraisonLe != null;
  const code = livree ? 90 : parties.length > 0 ? 55 : 25;
  const futurlog: ExpeditionConnue[] = [{ etat: null, codeEtat: code, colis: parties.length === 0 ? [] : [{ transporteur: null, codeEtat: code, dateExpedition: parties[0]! }] }];
  return construireFaits({
    decision, futurlog, tickets: [], mails: [], maintenant: t.getTime(), ...(parEmail === undefined ? {} : { parEmail }),
    shopify: { statutExpedition: x.statutExpedition, annulee: x.annuleeLe !== null, expeditions: [], creeeLe: x.creeeLe, statutFinancier: x.statutFinancier ?? null },
  }).map((f) => f.id).filter((f) => !/^(futurlog_transporteur|shopify_suivi|ticket_futurlog):/.test(f));
}
// --juger : le MÊME juge que celui des réponses de l'équipe (core/juge-concordance.ts, inchangé) lit le brouillon comme s'il était la réponse envoyée ;
// sa lecture (processus, demande traitée, gestes écrits dans le texte) est comparée à celle qu'il a faite de la vraie réponse de l'équipe.
type Lecture = { processus: string; traitee: string; theme: string; gestes: string[] };
type Mesure = { fil: string; rang: number; issue: string; refus: string[]; intention: string | null; piece: boolean; commande: string; conseilles: GesteConseille[]; equipe: GesteConseille[]; futurlog: number; gabarit: string | null;
  lueEquipe: Lecture | null; lueBrouillon: Lecture | null };
const avecJuge = process.argv.includes('--juger');
const usageJuge = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
const mesures: Mesure[] = [];
const usage = { inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };
const sautees: Record<string, number> = {};
const sauter = (raison: string): void => { sautees[raison] = (sautees[raison] ?? 0) + 1; };

async function rejouer(l: Ligne): Promise<void> {
  const g = gardes.get(l.fil_id);
  if (g === undefined) return sauter('fil_non_garde');
  const lus = g.fil.messages.filter((m) => !m.labelIds.includes('DRAFT')).sort((a, b) => a.date - b.date);
  const coupe = lus.findIndex((m) => m.id === l.reponse_equipe_gmail_id);
  if (coupe <= 0) return sauter('reponse_introuvable');
  const avant = lus.slice(0, coupe);
  const nous = (a: string): boolean => a.trim().toLowerCase() === boite;
  if (nous(avant.at(-1)!.de.adresse)) return sauter('dernier_message_equipe');
  const conversation = avant.map((m): MessageConversation => ({ auteur: nous(m.de.adresse) ? 'equipe' : 'cliente', date: m.date, objet: m.objet, texte: stripQuoted(m.texte), pieces: m.pieces?.length ?? (m.piecesJointes ? 1 : 0) }));
  const noms = [...new Set(avant.filter((m) => !nous(m.de.adresse)).flatMap((m) => [m.de.nom, m.repondreA?.nom ?? '']).filter((n) => n.trim() !== ''))];
  const limite = lus[coupe]!.date;
  const commandes = [...(numeros.get(l.fil_id) ?? [])];
  const futurlog = commandes.length === 0 ? [] : (await sql<{ le: Date; auteur: 'futurlog' | 'marchand'; texte: string }[]>`
    select m.le, m.auteur, m.texte from messages_portail m join tickets_portail t on t.ticket_futurlog = m.ticket_futurlog
    where t.commande = any(${commandes}) and m.le < ${new Date(limite).toISOString()}::timestamptz order by m.le`).map((m): EchangeFuturlog => ({ le: new Date(m.le).getTime(), auteur: m.auteur, texte: m.texte }));
  const faits = [...new Set([...(l.faits ?? []), ...await faitsDeCommande(l, avant.at(-1)!.de.adresse, new Date(avant.at(-1)!.date))])].sort();
  const r = await preparerReponse(client, { faits, etat: 'indetermine', prochaineAction: 'repondre_client', modeleConseille: 'aucun' }, conversation, null, noms, 60_000,
    fiches?.texte ?? null, { types: types?.texte ?? null, futurlog, pratique, permis });
  for (const k of Object.keys(usage) as (keyof typeof usage)[]) usage[k] += r.usage[k];
  const equipe = new Set((l.gestes ?? []).map((x) => GESTE_EQUIPE[x]).filter((x): x is GesteConseille => x !== undefined));
  let lueBrouillon: Lecture | null = null;
  if (avecJuge && r.gabarit !== null) {
    const j = await juger(client as never, { reponseEquipe: r.gabarit, demandeCliente: conversation.at(-1)!.texte }).catch(() => null);
    if (j !== null && j.ok) {
      for (const k of Object.keys(usageJuge) as (keyof typeof usageJuge)[]) usageJuge[k] += (j.usage as unknown as Record<string, number>)[k] ?? 0;
      lueBrouillon = { processus: j.sortie.processus, traitee: j.sortie.intentionTraitee, theme: j.sortie.theme, gestes: [...new Set(j.sortie.gestes.map((x) => GESTE_EQUIPE[x]!))] };
    }
  }
  const lueEquipe: Lecture | null = l.processus === null || l.traitee === null ? null : { processus: l.processus, traitee: l.traitee, theme: l.theme ?? 'sans_objet', gestes: [...new Set((l.gestes ?? []).map((x) => GESTE_EQUIPE[x]!))] };
  mesures.push({ lueEquipe, lueBrouillon, fil: hacherId(l.fil_id), rang: l.rang, issue: r.issue, refus: r.refus, intention: l.intention, piece: conversation.at(-1)!.pieces! > 0, commande: etatCommandeDesFaits(faits), conseilles: r.gestes, equipe: GESTES_CONSEILLES.filter((x) => equipe.has(x)), futurlog: futurlog.length, gabarit: r.gabarit });
}

const file = lignes.slice(0, max);
if (file.length > 0) await rejouer(file[0]!); // premier appel seul : il écrit le cache que les suivants relisent
let suivant = 1;
await Promise.all(Array.from({ length: 4 }, async () => { while (suivant < file.length) await rejouer(file[suivant++]!); }));

const table = (lignesDe: (g: GesteConseille) => [number, number, number]): Record<string, Record<string, number>> =>
  Object.fromEntries(GESTES_CONSEILLES.map((g) => { const [equipe, accord, enTrop] = lignesDe(g); return [g, { equipe, conseille_aussi: accord, manque: equipe - accord, conseille_sans_equipe: enTrop }]; }));
const ok = mesures.filter((m) => m.issue === 'ok' || m.issue === 'filtre'); // un brouillon refusé par le filtre garde ses gestes (codes)
console.log(`\nbrouillons : ${mesures.filter((m) => m.issue === 'ok').length} préparés sur ${mesures.length} appels ; issues : ${JSON.stringify(Object.fromEntries([...new Set(mesures.map((m) => m.issue))].map((i) => [i, mesures.filter((m) => m.issue === i).length])))} ; sautées : ${JSON.stringify(sautees)}`);
const refus: Record<string, number> = {};
for (const m of mesures) for (const r of m.refus) refus[r] = (refus[r] ?? 0) + 1;
console.log(`refus du filtre, par règle : ${JSON.stringify(refus)}`);
console.log(`commande lue dans Shopify : ${JSON.stringify(lectures)} ; état de la commande à la date du message : ${JSON.stringify(Object.fromEntries([...new Set(mesures.map((m) => m.commande))].map((c) => [c, mesures.filter((m) => m.commande === c).length])))}`);
console.log('\nPar réponse (même message) :');
console.table(table((g) => [ok.filter((m) => m.equipe.includes(g)).length, ok.filter((m) => m.equipe.includes(g) && m.conseilles.includes(g)).length, ok.filter((m) => !m.equipe.includes(g) && m.conseilles.includes(g)).length]));
const parFil = new Map<string, { conseilles: Set<GesteConseille>; equipe: Set<GesteConseille> }>();
for (const m of ok) {
  const f = parFil.get(m.fil) ?? { conseilles: new Set(), equipe: new Set() };
  for (const x of m.conseilles) f.conseilles.add(x);
  for (const x of m.equipe) f.equipe.add(x);
  parFil.set(m.fil, f);
}
const convs = [...parFil.values()];
console.log(`Par conversation (${convs.length}) :`);
console.table(table((g) => [convs.filter((f) => f.equipe.has(g)).length, convs.filter((f) => f.equipe.has(g) && f.conseilles.has(g)).length, convs.filter((f) => !f.equipe.has(g) && f.conseilles.has(g)).length]));
const egal = (a: Set<GesteConseille>, b: Set<GesteConseille>): boolean => a.size === b.size && [...a].every((x) => b.has(x));
const avecGeste = convs.filter((f) => f.equipe.size > 0);
console.log(`conversations où l'équipe a fait un geste : ${avecGeste.length} ; au moins un geste commun : ${avecGeste.filter((f) => [...f.equipe].some((x) => f.conseilles.has(x))).length} ; mêmes gestes exactement : ${avecGeste.filter((f) => egal(f.equipe, f.conseilles)).length}`);
const sansGeste = convs.filter((f) => f.equipe.size === 0);
console.log(`conversations sans geste de l'équipe : ${sansGeste.length} ; aucun geste conseillé non plus : ${sansGeste.filter((f) => f.conseilles.size === 0).length}`);
if (avecJuge) {
  const lus = mesures.filter((m) => m.lueEquipe !== null && m.lueBrouillon !== null);
  const meme = (f: (x: Lecture) => string): number => lus.filter((m) => f(m.lueEquipe!) === f(m.lueBrouillon!)).length;
  const gestesEgaux = lus.filter((m) => m.lueEquipe!.gestes.length === m.lueBrouillon!.gestes.length && m.lueEquipe!.gestes.every((g) => m.lueBrouillon!.gestes.includes(g))).length;
  console.log(`\nBrouillon lu par le juge des réponses de l'équipe (${lus.length} réponses comparées) : même démarche (processus) ${meme((x) => x.processus)} ; même demande traitée ${meme((x) => x.traitee)} ; même sujet ${meme((x) => x.theme)} ; mêmes gestes écrits ${gestesEgaux}`);
  const ecarts: Record<string, number> = {};
  for (const m of lus) if (m.lueEquipe!.processus !== m.lueBrouillon!.processus) { const k = `${m.lueEquipe!.processus} → ${m.lueBrouillon!.processus}`; ecarts[k] = (ecarts[k] ?? 0) + 1; }
  console.log(`démarches différentes (équipe → brouillon) : ${JSON.stringify(Object.fromEntries(Object.entries(ecarts).sort((a, b) => b[1] - a[1]).slice(0, 15)))}`);
  console.log(`jetons du juge : ${JSON.stringify(usageJuge)}`);
}
console.log(`avec échanges Futurlog lus : ${ok.filter((m) => m.futurlog > 0).length} réponse(s)`);
console.log(`jetons : ${JSON.stringify(usage)} ; coût ≈ ${coutUsd(MODELE_REPONSE_PRETE, usage).toFixed(2)} $`);
if (sortie !== null) writeFileSync(sortie, mesures.map((m) => JSON.stringify(m)).join('\n') + '\n');
await base.fermer();
