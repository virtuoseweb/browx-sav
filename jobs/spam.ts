// E-mails de clientes tombés dans le Spam (SPAM-REMONTE-1223, demande de Brow.X). Chaque passage réel ordinaire liste le Spam des FENETRE_JOURS_SPAM
// derniers jours, reconnaît les messages d'une cliente par des critères fermés, les sort du Spam (connectors/gmail-spam.ts) et les donne à la chaîne
// ordinaire du MÊME passage (le curseur filtre sur la date de réception : sans cette liste, un message reçu avant lui ne serait jamais lu).
//
// Jamais remonté : expéditeur non authentifié (R13 a, jobs/entree.ts), Reply-To différent, rebond, réponse automatique, notification, liste de
// diffusion, Futurlog, [SPAM], notre propre adresse, consigne écrite au service, offre de service (démarchage).
// Reconnu, au moins un : (a) formulaire de contact de la boutique ; (b) fil où la boîte a déjà écrit, ou réponse à l'un de nos messages ; (c)
// demandeuse déjà connue en base (empreinte), ou cliente Shopify avec une commande (fenêtre de connectors/shopify.ts) ; (d) n° de commande réel à
// son adresse. Les messages laissés dans le Spam ne sont ni gardés ni montrés : seuls leurs identifiants Gmail et une issue en code sont notés.
import { ErreurGmail } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { ErreurShopify } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import { consigneLue } from '../core/exclusions-dures.ts';
import { lire as lireLexiques, offreDeServiceSeule, voixEntreprise } from '../core/route/lexiques.ts';
import { formaterNumero, numerosStricts } from '../core/route/numero.ts';
import { estFormulaire, exclusionDuMessage } from '../eval/extract.ts';
import { analyserFil, estAdresseBrowX } from './entree.ts';

export const FENETRE_JOURS_SPAM = 14;
export const REQUETE_SPAM = `in:spam newer_than:${FENETRE_JOURS_SPAM}d`;
// SPAM-REPOND-1225 (Simon, 2026-12-25 : « ouvre » les messages sortis du spam après trois jours) : tout message que le Spam rend (FENETRE_JOURS_SPAM jours) suit la chaîne
// ordinaire, avec toutes ses gardes. Au-delà (passage interrompu, repris plus tard), il va à l'équipe (jobs/passage.ts, `spam_ancien`).
export const SPAM_REPONSE_MAX_MS = FENETRE_JOURS_SPAM * 86_400_000;
export const PAGES_SPAM = 2;
export const PAR_PAGE_SPAM = 500; // même coût par page quel que soit le nombre
export const FILS_SPAM_MAX = 20; // fils lus en entier par passage (threads.get format=full : 120 unités chacun)
export const NUMEROS_SPAM_MAX = 3;
export const REFERENCES_SPAM_MAX = 2;
export const BUDGET_SPAM_MS = 90_000; // au-delà, plus aucun fil n'est ouvert : le reste attend le passage suivant

export interface GmailSpam {
  lister(): Promise<{ messages: { id: string; filId: string }[]; tronque: boolean }>;
  lireFil(filId: string): Promise<FilGmail>; // Spam compris
  sortir(messageId: string): Promise<void>;
  envoyeParNous(messageIdEntete: string): Promise<boolean>; // message envoyé par la boîte portant ce Message-ID
}

// Par message : 'n' non reconnu, 'a' à sortir (noté AVANT l'écriture Gmail), 'r' sorti, à décider, 'f' décidé. `f` : fil ; `d` : date du message.
export type Issue = 'n' | 'a' | 'r' | 'f';
export type MemoireSpam = Record<string, { f: string; d: number; e: Issue }>;

export interface DepotSpam {
  ouvert(): Promise<boolean>; // réglage `spam_remonte`
  lireMemoire(): Promise<MemoireSpam>;
  ecrireMemoire(m: MemoireSpam): Promise<void>;
  demandeurConnu(adresse: string): Promise<boolean>;
  messageIdEnvoye(ids: string[]): Promise<boolean>; // un de ces Message-ID est au journal de nos envois
}

export interface DepsSpam {
  gmail: GmailSpam;
  depot: DepotSpam;
  boite: string;
  maintenant: Date;
  ombre: boolean; // passage d'essai : on compte, rien n'est écrit dans Gmail
  commandesDuClient(email: string): Promise<CommandeShopify[]>;
  commandeParNom(numero: string): Promise<CommandeShopify | null>;
  compter(cle: string, n?: number): void;
}

export interface RemonteeSpam {
  aLire: string[]; // fils à lire au passage, hors liste et hors curseur
  finir(decides: ReadonlySet<string>): Promise<void>; // fils dont le passage a tiré une issue : plus jamais repris
}

const RIEN: RemonteeSpam = { aLire: [], finir: async () => {} };

const referencesDe = (m: MessageGmail): string[] =>
  [...new Set(`${m.entetes['in-reply-to'] ?? ''} ${m.entetes.references ?? ''}`.match(/<[A-Za-z0-9._%+=-]{1,128}@[A-Za-z0-9.-]{1,128}>/g) ?? [])].slice(-10);

// Le n° que Shopify refuse (forme, historique trop long) vaut « pas de commande » ; une panne d'accès ou de réseau remonte : le fil sera rejugé.
async function sinonVide<T>(p: Promise<T>, vide: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ErreurShopify && (e.code === 'argument_invalide' || e.code === 'lecture_partielle')) return vide;
    throw e;
  }
}

// Le message en Spam est-il celui d'une cliente ? `fil` : le fil entier (Spam compris), pour « la boîte a déjà écrit ».
export async function reconnaitre(fil: FilGmail, m: MessageGmail, d: Pick<DepsSpam, 'boite' | 'gmail' | 'depot' | 'commandesDuClient' | 'commandeParNom'>): Promise<boolean> {
  // Le message seul : identité, authentification et exclusions lues comme le routeur les lit d'un premier message.
  const a = analyserFil({ id: fil.id, messages: [{ ...m, labelIds: m.labelIds.filter((l) => l !== 'SPAM') }] }, d.boite);
  if (a.type !== 'retenu') return false;
  const f = a.fil;
  const texte = [f.objet, ...f.messages.map((x) => x.texte)].join('\n\n');
  if (f.exclusion !== null || exclusionDuMessage(m) !== null || f.demandeur === '' || estAdresseBrowX(f.demandeur, d.boite)) return false;
  if (!f.expediteur.authentifie || f.expediteur.replyToDifferent) return false;
  if (consigneLue([m.objet, texte, f.texteMasque].join('\n'))) return false;
  if (offreDeServiceSeule(texte)) return false;
  // Offre d'entreprise (voix « nous » et mot de vente ou de distribution) : le formulaire (que n'importe qui remplit) et une simple adresse déjà vue en
  // base ne suffisent pas. Une preuve d'achat ou un échange avec la boîte l'emporte (un institut client écrit « nous » et « devis »).
  const offre = voixEntreprise(texte) && lireLexiques(texte).demarchage;
  // (a)
  if (estFormulaire(m) && !offre) return true;
  // (b)
  if (fil.messages.some((x) => x.id !== m.id && x.labelIds.includes('SENT') && !x.labelIds.includes('DRAFT'))) return true;
  const refs = referencesDe(m);
  if (refs.length > 0) {
    if (await d.depot.messageIdEnvoye(refs)) return true;
    for (const r of refs.slice(-REFERENCES_SPAM_MAX)) if (await d.gmail.envoyeParNous(r)) return true;
  }
  // (c)
  if (!offre && await d.depot.demandeurConnu(f.demandeur)) return true;
  try {
    if ((await d.commandesDuClient(f.demandeur)).length > 0) return true;
  } catch (e) {
    if (e instanceof ErreurShopify && e.code === 'lecture_partielle') return true; // historique trop long à lire : cliente
    if (!(e instanceof ErreurShopify && e.code === 'argument_invalide')) throw e;
  }
  // (d) Commande plus ancienne que la fenêtre de l'historique, lue par son n°.
  for (const n of numerosStricts(texte).slice(0, NUMEROS_SPAM_MAX)) {
    const c = await sinonVide(d.commandeParNom(formaterNumero(n)), null);
    if (c !== null && c.email === f.demandeur) return true;
  }
  return false;
}

// Ne lève jamais : toute panne est comptée (`spam_en_echec`) et le passage continue.
export async function remonterSpam(d: DepsSpam): Promise<RemonteeSpam> {
  let memoire: MemoireSpam;
  let ouvert: boolean;
  try {
    ouvert = await d.depot.ouvert();
    memoire = await d.depot.lireMemoire();
  } catch {
    d.compter('spam_en_echec');
    return RIEN;
  }
  // Fenêtre de la recherche, un jour de marge : au-delà, le message n'est plus listé. Ce qui est sorti et non décidé n'est jamais oublié.
  const plancher = d.maintenant.getTime() - (FENETRE_JOURS_SPAM + 1) * 86_400_000;
  memoire = Object.fromEntries(Object.entries(memoire).filter(([, v]) => v.d >= plancher || v.e === 'a' || v.e === 'r'));
  // Sortis du Spam mais pas encore décidés (passage interrompu, lecture en échec) : repris, réglage coupé compris (ils sont dans la boîte).
  const enAttente = (): string[] => [...new Set(Object.values(memoire).filter((v) => v.e === 'r').map((v) => v.f))];
  const finir = async (decides: ReadonlySet<string>): Promise<void> => {
    let change = false;
    for (const v of Object.values(memoire)) if (v.e === 'r' && decides.has(v.f)) { v.e = 'f'; change = true; }
    if (!change) return;
    try {
      await d.depot.ecrireMemoire(memoire);
    } catch {
      d.compter('spam_en_echec');
    }
  };
  const issue = (): RemonteeSpam => ({ aLire: enAttente(), finir });
  if (!ouvert) return issue();
  try {
    // 'a' d'un passage précédent : l'écriture a-t-elle pris ? Le fil le dit : sorti, à décider ('r') ; encore en Spam, oublié puis rejugé.
    const incertains = Object.entries(memoire).filter(([, v]) => v.e === 'a');
    for (const [id, v] of incertains) {
      try {
        const m = (await d.gmail.lireFil(v.f)).messages.find((x) => x.id === id);
        if (m !== undefined && !m.labelIds.includes('SPAM')) v.e = 'r';
        else delete memoire[id];
      } catch {
        d.compter('spam_en_echec');
      }
    }
    if (incertains.length > 0) await d.depot.ecrireMemoire(memoire);
    const liste = await d.gmail.lister();
    if (liste.tronque) d.compter('spam_liste_tronquee');
    const parFil = new Map<string, string[]>();
    for (const x of liste.messages) {
      const connu = memoire[x.id];
      if (connu !== undefined) continue; // déjà jugé ; sorti puis remis en Spam par l'équipe : jamais repris
      parFil.set(x.filId, [...(parFil.get(x.filId) ?? []), x.id]);
    }
    const debut = Date.now();
    const reconnus: { id: string; filId: string; date: number }[] = [];
    let ouverts = 0;
    for (const [filId, ids] of parFil) {
      if (ouverts >= FILS_SPAM_MAX || Date.now() - debut > BUDGET_SPAM_MS) { d.compter('spam_reporte'); break; }
      ouverts++;
      try {
        const fil = await d.gmail.lireFil(filId);
        for (const m of fil.messages) {
          if (!ids.includes(m.id) || !m.labelIds.includes('SPAM') || m.labelIds.includes('DRAFT')) continue;
          if (await reconnaitre(fil, m, d)) reconnus.push({ id: m.id, filId, date: m.date });
          else memoire[m.id] = { f: filId, d: m.date, e: 'n' };
        }
      } catch {
        d.compter('spam_en_echec'); // rien n'est noté : rejugé au passage suivant
      }
    }
    if (d.ombre) {
      if (reconnus.length > 0) d.compter('spam_a_remonter', reconnus.length);
      await d.depot.ecrireMemoire(memoire);
      return issue();
    }
    // Noté avant l'écriture : un arrêt entre les deux ne perd pas le message.
    for (const r of reconnus) memoire[r.id] = { f: r.filId, d: r.date, e: 'a' };
    await d.depot.ecrireMemoire(memoire);
    for (const r of reconnus) {
      try {
        await d.gmail.sortir(r.id);
        memoire[r.id]!.e = 'r';
        d.compter('spam_remontes');
      } catch (e) {
        // Refus certain (4xx) : toujours dans le Spam, rejugé. Sinon (coupure, 5xx) Gmail a pu l'appliquer : 'a' reste, résolu au passage suivant.
        if (e instanceof ErreurGmail && e.statut >= 400 && e.statut < 500) delete memoire[r.id];
        d.compter('spam_en_echec');
      }
    }
    await d.depot.ecrireMemoire(memoire);
  } catch {
    d.compter('spam_en_echec');
  }
  return issue();
}
