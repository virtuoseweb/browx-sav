// Identité de la cliente retrouvée au passage (lot « identité de la cliente »). Une demande sans n° de commande dans l'objet ni le texte garde
// pourtant un demandeur : ses commandes Shopify (lues pour le routeur, lot L16) disent qui c'est. On en garde, en base, trois faits sans
// aucune donnée personnelle : l'identifiant Shopify du client (une seule valeur sûre), les n° de ses commandes récentes (distincts des n°
// cités) et la façon de l'avoir retrouvé. Quand l'adresse ne donne rien, le nom complet lu dans le message est cherché dans Shopify, retenu
// seulement si un seul client le porte exactement, et marqué « à confirmer » (retrouvePar = 'nom').
// Une cliente écrit souvent d'une autre adresse que celle de sa commande (Simon, 2026-11-15) : un n° cité dont la commande porte une autre adresse
// rattache la demande au client de cette commande quand le nom lu dans le message est celui de la commande (mêmes mots, dans n'importe quel ordre :
// « Lehhit Amel » = « Amel Lehhit ») ; retrouvePar = 'commande'. Sans nom concordant, rien n'est rattaché (un n° mal recopié désignerait une autre
// personne) : la recherche par le nom prend le relais.
//
// Ces faits servent la vue, l'enquête et la réponse proposée. Ils ne sont jamais lus par le routeur : aucun envoi automatique n'en dépend
// (jobs/identite.test.ts le prouve sur la décision elle-même).
import { COMMANDES_RETROUVEES_MAX } from '../connectors/shopify.ts';
import type { CommandeShopify } from '../connectors/shopify.ts';
import type { CheminIdentite } from '../store/schema.ts';
import type { ExpeditionFuturlog } from '../connectors/futurlog.ts';
import { valeursDe } from '../core/faits.ts';
import type { Fait } from '../core/faits.ts';
import { commandeDeBase } from '../core/renvoi.ts';
export type { CheminIdentite };

export const NOMS_MAX_PAR_PASSAGE = 10; // recherches « par le nom » d'un passage : au-delà, le fil reste sans identité (une requête de plus par fil)
const COMMANDES_POUR_LE_CLIENT = 3; // commandes dont on lit le client Shopify : une requête, les trois plus récentes

// Chemins de rattachement (Simon, 2026-11-23 : « plusieurs moyens de trouver ou retrouver l'info en faisant les bons liens entre shopify/email/futurlog/
// numéro de commande »), essayés du plus sûr au moins sûr, arrêt au premier résultat unique, jamais un choix entre plusieurs candidats :
//   adresse     l'adresse du demandeur (expéditrice, Reply-To du formulaire) a des commandes ;
//   suivi       un n° de suivi cité est celui d'un colis Futurlog lu par le passage : sa commande (un seul colis, une seule commande) ;
//   commande    un n° cité porte une autre adresse, le nom lu est celui de la commande ;
//   email_cite  une autre adresse écrite par la cliente (champ E-mail du formulaire, texte, signature) a des commandes, d'un seul client ;
//   telephone   un téléphone écrit (champ du formulaire avec son indicatif, texte, signature) désigne un seul client Shopify ;
//   nom         un seul client porte exactement le nom lu (à confirmer).
// Ni le portail Futurlog ni le point relais ne sont des chemins de recherche : ils partent d'une commande déjà trouvée (enrichissements). Le chemin
// suivi est écrit avec la décision (decisions.retrouve_par) et affiché dans le dossier ; les valeurs cherchées restent en mémoire.
// Liste fermée : store/schema.ts CHEMINS_IDENTITE (contrainte decisions_retrouve_par, migration 0067).

export interface IdentiteClient {
  clientShopifyId: string | null;
  commandesRetrouvees: string[];
  retrouvePar: CheminIdentite;
}

// Pistes lues dans le fil (core/faits.ts), en mémoire seulement. Absentes : chemins d'avant le lot (adresse, commande, nom).
export interface PistesIdentite {
  emails?: string[]; // adresses écrites par la cliente, autres que le demandeur
  telephones?: string[]; // forme normalisée (core/faits.ts normaliserTelephone)
  commandeDuSuivi?: string | null; // commande du colis Futurlog dont le n° de suivi est cité (jobs/passage.ts, une seule)
}

export interface SourcesIdentite {
  // Client Shopify de chaque commande (connectors/shopify.ts, clientsDesCommandes) ; absent : l'identifiant reste inconnu.
  clientsDesCommandes?(numeros: string[]): Promise<{ numero: string; email: string | null; clientId: string | null; nom?: string | null }[]>;
  // Client retrouvé par son nom exact (connectors/shopify.ts, clientParNomExact) ; absent : pas de recherche de secours.
  clientParNom?(nom: string): Promise<{ id: string; numeros: string[] } | null>;
  // Commandes récentes d'une adresse (connectors/shopify.ts, commandesDuClient, même lecture que l'historique du demandeur) ; absent : chemin email_cite coupé.
  commandesParEmail?(email: string): Promise<CommandeShopify[]>;
  // Client unique d'un téléphone (connectors/shopify.ts, clientParTelephone) ; absent : chemin telephone coupé.
  clientParTelephone?(telephone: string): Promise<{ id: string; numeros: string[] } | null>;
}

export interface Budget { restant: number }

const EMAILS_MAX = 2; // adresses citées cherchées par fil : au-delà, la cliente en donne trop pour qu'une seule soit sûre

const motsDuNom = (n: string): string[] =>
  n.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().split(' ').filter((m) => m.length > 0).sort();
// Même personne : au moins deux mots, les mêmes mots (casse, accents, ponctuation et ordre repliés).
export function memeNom(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return false;
  const x = motsDuNom(a);
  const y = motsDuNom(b);
  return x.length >= 2 && x.length === y.length && x.every((m, i) => m === y[i]);
}

// null : rien de sûr (Shopify illisible, aucun chemin n'a donné un résultat unique). Cette lecture ne sert que la vue : son échec (donnée, HTTP 500,
// réseau, délai) ne doit jamais changer l'issue du passage, le fil garde sa décision et reste sans identité. `remonte` ne désigne que l'arrêt
// du passage (authentification refusée), qui s'impose de toute façon aux autres lectures. Chaque recherche de secours (tout chemin après l'adresse,
// hors suivi, déjà lu) consomme une unité du budget du passage.
export async function identifierClient(
  sources: SourcesIdentite, f: { demandeur: string; nomLu?: string | null }, historique: CommandeShopify[], autresLues: boolean, cites: string[],
  remonte: (e: unknown) => boolean, budgetNoms: Budget, pistes: PistesIdentite = {},
): Promise<IdentiteClient | null> {
  if (!autresLues) return null;
  const distincts = (numeros: string[]): string[] => [...new Set(numeros)].filter((n) => !cites.includes(n)).slice(0, COMMANDES_RETROUVEES_MAX);
  const demandeur = f.demandeur.trim().toLowerCase();
  // Client unique des commandes lues d'une adresse (null : aucun compte, plusieurs, ou lecture en échec).
  async function clientDe(numeros: string[], email: string): Promise<string | null> {
    if (!sources.clientsDesCommandes) return null;
    try {
      const lignes = await sources.clientsDesCommandes(numeros.slice(0, COMMANDES_POUR_LE_CLIENT));
      const ids = new Set(lignes.filter((l) => l.clientId !== null && l.email === email).map((l) => l.clientId!));
      return ids.size === 1 ? [...ids][0]! : null;
    } catch (e) {
      if (remonte(e)) throw e;
      return null;
    }
  }
  if (historique.length > 0) {
    // Les commandes de l'historique sont déjà celles de cette adresse ; la comparaison reste faite : un seul client, sinon aucun.
    const clientShopifyId = await clientDe(historique.map((c) => c.numero), demandeur);
    return { clientShopifyId, commandesRetrouvees: distincts(historique.map((c) => c.numero)), retrouvePar: 'adresse' };
  }
  // Suivi : la commande vient des expéditions déjà lues (aucune requête) ; un n° déjà cité n'apprend rien.
  if (pistes.commandeDuSuivi != null && !cites.includes(pistes.commandeDuSuivi)) {
    return { clientShopifyId: null, commandesRetrouvees: [pistes.commandeDuSuivi], retrouvePar: 'suivi' };
  }
  const nomLu = f.nomLu == null || f.nomLu === '' ? null : f.nomLu;
  // N° cités dont la commande porte une autre adresse : client de la commande si le nom concorde (une requête, au plus trois n°).
  if (nomLu !== null && sources.clientsDesCommandes && cites.length > 0 && budgetNoms.restant > 0) {
    budgetNoms.restant--;
    try {
      const lignes = await sources.clientsDesCommandes(cites.slice(0, COMMANDES_POUR_LE_CLIENT));
      const ids = new Set(lignes.filter((l) => l.clientId !== null && memeNom(l.nom, nomLu)).map((l) => l.clientId!));
      if (ids.size === 1) return { clientShopifyId: [...ids][0]!, commandesRetrouvees: [], retrouvePar: 'commande' };
    } catch (e) {
      if (remonte(e)) throw e;
    }
  }
  // Adresses écrites par la cliente : une seule qui a des commandes, sinon rien (jamais un choix entre deux).
  const emails = [...new Set((pistes.emails ?? []).map((e) => e.trim().toLowerCase()))].filter((e) => e !== '' && e !== demandeur).slice(0, EMAILS_MAX);
  if (sources.commandesParEmail && emails.length > 0) {
    const trouvees: { email: string; commandes: CommandeShopify[] }[] = [];
    for (const email of emails) {
      if (budgetNoms.restant <= 0) break;
      budgetNoms.restant--;
      try {
        const c = await sources.commandesParEmail(email);
        if (c.length > 0) trouvees.push({ email, commandes: c });
      } catch (e) {
        if (remonte(e)) throw e;
      }
    }
    if (trouvees.length > 1) return null; // deux adresses citées ont des commandes : aucun choix deviné
    if (trouvees.length === 1) {
      const { email, commandes } = trouvees[0]!;
      return { clientShopifyId: await clientDe(commandes.map((c) => c.numero), email), commandesRetrouvees: distincts(commandes.map((c) => c.numero)), retrouvePar: 'email_cite' };
    }
  }
  const telephones = [...new Set(pistes.telephones ?? [])];
  if (sources.clientParTelephone && telephones.length === 1 && budgetNoms.restant > 0) {
    budgetNoms.restant--;
    try {
      const r = await sources.clientParTelephone(telephones[0]!);
      if (r !== null) return { clientShopifyId: r.id, commandesRetrouvees: distincts(r.numeros), retrouvePar: 'telephone' };
    } catch (e) {
      if (remonte(e)) throw e;
    }
  }
  if (nomLu === null || budgetNoms.restant <= 0 || !sources.clientParNom) return null;
  budgetNoms.restant--;
  try {
    const r = await sources.clientParNom(nomLu);
    return r === null ? null : { clientShopifyId: r.id, commandesRetrouvees: distincts(r.numeros), retrouvePar: 'nom' };
  } catch (e) {
    if (remonte(e)) throw e;
    return null;
  }
}

// Commande d'un n° de suivi cité : colis des expéditions Futurlog déjà lues par le passage dont le n° de suivi est égal (casse et blancs repliés).
// Une seule commande pour l'ensemble des n° cités, sinon null (aucune, ou plusieurs : rien de deviné).
export function commandeDuSuivi(suivis: readonly string[], expeditions: readonly ExpeditionFuturlog[]): string | null {
  const plie = (s: string): string => s.replace(/\s+/g, '').toUpperCase();
  const voulus = new Set(suivis.map(plie).filter((s) => s.length >= 8));
  if (voulus.size === 0) return null;
  const trouvees = new Set(expeditions.filter((e) => e.colis.some((c) => c.numeroSuivi !== null && voulus.has(plie(c.numeroSuivi)))).map((e) => commandeDeBase(e.numero))); // RENVOI-SUIVI-1223 : « #19387BIS » est la commande #19387
  return trouvees.size === 1 ? [...trouvees][0]! : null;
}

// Pistes de recherche tirées des faits du fil (core/faits.ts) et des faits de l'IA retenus par le contrôle. Téléphones : un même numéro écrit sous deux
// formes (indicatif, 0 national) compte une fois (9 derniers chiffres).
export function pistesDesFaits(faits: readonly Fait[], expeditions: readonly ExpeditionFuturlog[]): PistesIdentite {
  const tels = new Map<string, string>();
  for (const t of valeursDe(faits, 'telephone')) {
    const cle = t.replace(/\D/g, '').slice(-9);
    if (!tels.has(cle)) tels.set(cle, t);
  }
  return { emails: valeursDe(faits, 'email'), telephones: [...tels.values()], commandeDuSuivi: commandeDuSuivi(valeursDe(faits, 'numero_suivi'), expeditions) };
}
