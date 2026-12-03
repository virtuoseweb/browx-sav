// Réponses passées de l'équipe vers la base de connaissance (H12 h, lot K9, conception `h12/ingestion-h13.md` §4). Script LOCAL lancé par Simon :
// `node --env-file=.env jobs/connaissance-boite.ts [--a-blanc | --ecrire] [--max N]` (à blanc par défaut, 50 fils au plus, borne 200).
// Aucun appel d'IA, aucune dépense, aucune écriture externe : Gmail en lecture seule (getThread), un fil à la fois. Ordre : interrupteur d'arrêt,
// réglage `connaissance_boite_active` (administration, absent = coupé) lus AVANT le jeton Gmail ; coupé : sortie 0, aucune lecture.
// Les textes restent en mémoire : seul un texte filtré (core/connaissance-boite.ts) atteint la base, par creerInformation (origine `equipe`, auteur
// `service`, donc « À vérifier ») ; il ne sert aucune réponse tant qu'une personne ne l'a pas vérifié (store/connaissance.ts admissibleCandidate).
// Relancer n'écrit rien en double : une entrée de la boîte au même texte, quel que soit son état ou une de ses versions (texte d'origine d'une entrée corrigée), n'est jamais recréée. Sortie : des codes et des
// nombres, jamais un texte, un nom, une adresse ni un identifiant de fil. Importé par personne ; absent des workflows et de la version du routeur.
import { accessToken, ErreurGmail, estQuotaJournalier, getThread } from '../connectors/gmail.ts';
import type { FilGmail, MessageGmail } from '../connectors/gmail.ts';
import { collectNames } from '../core/anonymize.ts';
import { lireMd } from '../core/modeles.ts';
import { MODELES_CATALOGUE } from '../core/catalogue-modeles.ts';
import { MESSAGES_ATTENTE, MODELES } from '../core/route/types.ts';
import { ECARTS_PHRASE, lireReponseEquipe, REFUS_BOITE } from '../core/connaissance-boite.ts';
import type { EcartPhrase, ProduitConnu, RefusBoite } from '../core/connaissance-boite.ts';
import { AUTEUR_SERVICE, empreinteInformation } from '../core/connaissance-controle.ts';
import { estFormulaire, estRebond, estReponseAutomatique, parserFormulaire } from '../eval/extract.ts';
import { creerInformation, RefusConnaissance } from '../store/connaissance.ts';
import { boiteOuverte, ecrireCurseurBoite, empreinteBoiteConnue, empreintesVersionsBoite, filsDeLaBoite, lireCurseurBoite, produitsConnus, questionDuFil } from '../store/connaissance-boite.ts';
import type { PositionBoite } from '../store/connaissance-boite.ts';
import { exigerTables, lireInterrupteur, ouvrir } from '../store/db.ts';
import type { Db } from '../store/db.ts';
import { nosEnvoisDuFil } from '../store/dernier-auteur.ts';
import { estAccuseAutomatique, estAdresseBrowX, estNotreEnvoi, nosEnvois } from './entree.ts';
import type { NosEnvois } from './entree.ts';
import { deNotreCote } from './ombre-rangs.ts';

export const MAX_DEFAUT = 50;
export const MAX_ABSOLU = 200;

export type EtatBoite = 'arret' | 'coupe' | 'fait' | 'quota';
export interface BilanBoite {
  etat: EtatBoite;
  mode: 'a_blanc' | 'ecrire';
  fils: number; // fils retenus par la sélection
  lus: number;
  illisibles: number; // erreur passagère : le curseur s'arrête avant le fil, relu à la tournée suivante
  introuvables: number; // fil supprimé ou disparu (404, 410) : compté à part, le curseur le dépasse
  sautes: number; // fil refusé pour de bon par Gmail (autre 4xx propre au fil, 400 surtout) : sauté, compté, le curseur le dépasse ; jamais 401, 403, 408, 429 ni 5xx
  reponses: number; // réponses de l'équipe trouvées (ni envoi connu, ni brouillon, ni réponse automatique, adressées à une cliente du fil)
  sansDemande: number; // réponse sans message de la cliente avant elle
  sansQuestion: number; // fil retenu par sa seule question notée, sans question unique et ouverte : sauté, le curseur le dépasse
  liees: number; // informations écrites reliées à la question notée par le service (0 à blanc)
  retenues: number; // informations prêtes après le filtre (doublons compris)
  doublons: number;
  ecrites: number; // 0 à blanc
  refus: Record<RefusBoite | 'controle_base', number>;
  ecarts: Record<EcartPhrase, number>;
}

export interface SourcesBoite { lireFil(id: string): Promise<FilGmail> }

const bilanVide = (ecrire: boolean): BilanBoite => ({
  etat: 'fait', mode: ecrire ? 'ecrire' : 'a_blanc', fils: 0, lus: 0, illisibles: 0, introuvables: 0, sautes: 0, reponses: 0, sansDemande: 0, sansQuestion: 0, liees: 0, retenues: 0, doublons: 0, ecrites: 0,
  refus: Object.fromEntries([...REFUS_BOITE, 'controle_base'].map((r) => [r, 0])) as BilanBoite['refus'],
  ecarts: Object.fromEntries(ECARTS_PHRASE.map((e) => [e, 0])) as Record<EcartPhrase, number>,
});

// Porte du script : interrupteur d'arrêt, puis réglage (une valeur illisible lève). Lue avant tout jeton et avant chaque fil.
export async function porteBoite(db: Db): Promise<'arret' | 'coupe' | 'ouvert'> {
  if (await lireInterrupteur(db)) return 'arret';
  return (await boiteOuverte(db)) ? 'ouvert' : 'coupe';
}

const adresse = (m: MessageGmail): string => (estFormulaire(m) ? m.repondreA?.adresse ?? '' : m.de.adresse).trim().toLowerCase();
const parasite = (m: MessageGmail): boolean => estRebond(m) || estReponseAutomatique(m);

// Textes des modèles d'attente et d'accusé du service (MESSAGES_ATTENTE : T15, T18, T93, T95, T111, T112, T115, T140 à T143), lus dans le dossier des modèles :
// bloc entre ``` de chaque fichier. Un modèle illisible lève (jamais ignoré : la garde s'ouvrirait en silence).
export function texteDuModele(code: string): string {
  const fichier = MODELES_CATALOGUE.find((m) => m.code === code)?.fichier ?? `${MODELES[code as keyof typeof MODELES]}.fr.md`;
  return [...lireMd(fichier).matchAll(/```\n([\s\S]*?)```/g)].map((m) => m[1]!).join('\n');
}
export const textesDuService = (): string[] => MESSAGES_ATTENTE.map(texteDuModele).filter((t) => t.trim() !== '');

interface PaireLue { demande: string; cliente: string[]; reponse: string; noms: string[] }

// Paires (message de la cliente, réponse de l'équipe) d'un fil. Une réponse de l'équipe : envoyée depuis la boîte (deNotreCote), ni brouillon, ni envoi
// connu du service ou de l'application (estNotreEnvoi), ni réponse automatique ou rebond, adressée (To) à une cliente du fil (même règle que
// auteurDuDernierMessage). Noms : ceux des clientes (en-têtes, champ Nom du formulaire, signatures) ; jamais le nom affiché de la boîte.
export function pairesDuFil(fil: FilGmail, boite: string, nos: NosEnvois): { paires: PaireLue[]; sansDemande: number } {
  const ms = fil.messages;
  const clientes = new Set(ms.filter((m) => !deNotreCote(m, boite) && !estRebond(m)).map(adresse).filter((a) => a !== '' && !estAdresseBrowX(a, boite)));
  const brut: string[] = [];
  for (const m of ms) {
    if (!deNotreCote(m, boite)) brut.push(m.de.nom, m.repondreA?.nom ?? '', estFormulaire(m) ? parserFormulaire(m.texte)?.nom ?? '' : '');
    for (const d of m.a) if (clientes.has(d.adresse.trim().toLowerCase())) brut.push(d.nom);
  }
  const paires: PaireLue[] = [];
  let sansDemande = 0;
  ms.forEach((m, i) => {
    // Un accusé de réception de la boutique reconnu à ses phrases (sans en-tête) n'est pas la réponse de l'équipe (ACCUSES-CONNAISSANCE-BOITE, estAccuseAutomatique).
    if (!deNotreCote(m, boite) || m.labelIds.includes('DRAFT') || estNotreEnvoi(m, nos) || parasite(m) || estAccuseAutomatique(m, boite)) return;
    if (!m.a.some((d) => clientes.has(d.adresse.trim().toLowerCase()))) return;
    // Tous les messages de la cliente avant la réponse (santé, reprise) ; le dernier est la demande (ancrage du produit).
    const avant = ms.slice(0, i).filter((x) => !deNotreCote(x, boite) && !parasite(x));
    const demande = avant.at(-1);
    if (demande === undefined) { sansDemande++; return; }
    const texteDe = (x: MessageGmail): string => (estFormulaire(x) ? parserFormulaire(x.texte)?.message ?? x.texte : x.texte);
    const noms = [...new Set([...collectNames({ from: brut, texte: m.texte }), ...avant.flatMap((x) => collectNames({ texte: x.texte }))])];
    paires.push({ demande: texteDe(demande), cliente: avant.map(texteDe), reponse: m.texte, noms });
  });
  return { paires, sansDemande };
}

export async function ingererBoite(o: {
  db: Db; sources: SourcesBoite; boite: string; maintenant: Date; ecrire: boolean; max: number; journal?: (ligne: string) => void;
}): Promise<BilanBoite> {
  const journal = o.journal ?? ((l: string) => console.log(l));
  const bilan = bilanVide(o.ecrire);
  const porte = await porteBoite(o.db);
  if (porte !== 'ouvert') {
    bilan.etat = porte;
    journal(porte === 'arret' ? 'boîte : interrupteur d’arrêt actif, rien n’est lu' : 'boîte : lecture coupée (connaissance_boite_active), rien n’est lu');
    return bilan;
  }
  const max = Math.min(Math.max(1, Math.trunc(o.max)), MAX_ABSOLU);
  const cibles = await filsDeLaBoite(o.db, await lireCurseurBoite(o.db), max);
  bilan.fils = cibles.length;
  const service = textesDuService();
  const produits: ProduitConnu[] = await produitsConnus(o.db);
  const connues = await empreintesVersionsBoite(o.db); // toutes les versions des entrées de la boîte, texte d'origine d'une entrée corrigée compris
  const vues = new Set<string>(); // empreintes déjà retenues dans cette tournée (à blanc : rien n'est écrit entre deux fils)
  let curseurBloque = false;
  for (const cible of cibles) {
    const encore = await porteBoite(o.db);
    if (encore !== 'ouvert') { bilan.etat = encore; break; }
    // Question notée par le service (une seule, encore ouverte) : la fiche lui est reliée. Un fil retenu par elle seule sans question utilisable n'est pas lu.
    const noteeDuFil = await questionDuFil(o.db, cible.id);
    if (cible.parQuestion && noteeDuFil === null) {
      bilan.sansQuestion++;
      if (o.ecrire && !curseurBloque) await ecrireCurseurBoite(o.db, { le: cible.le, id: cible.id });
      continue;
    }
    let fil: FilGmail;
    try {
      fil = await o.sources.lireFil(cible.id);
    } catch (e) {
      if (estQuotaJournalier(e)) { bilan.etat = 'quota'; break; }
      // Fil supprimé ou disparu : il ne sera jamais lisible, le relire à chaque tournée bloquerait le curseur à vie (revue K9, S2).
      if (e instanceof ErreurGmail && (e.statut === 404 || e.statut === 410)) {
        bilan.introuvables++;
        if (o.ecrire && !curseurBloque) await ecrireCurseurBoite(o.db, cible);
        continue;
      }
      // Refus permanent de ce fil seul (400…) : le relire à chaque tournée bloquerait le curseur à vie, comme un fil supprimé ; sauté, compté, dit dans le bilan.
      if (estRefusDuFil(e)) {
        bilan.sautes++;
        if (o.ecrire && !curseurBloque) await ecrireCurseurBoite(o.db, cible);
        continue;
      }
      bilan.illisibles++;
      curseurBloque = true; // le fil sera relu à la prochaine tournée, les suivants aussi (leurs entrées sont des doublons)
      continue;
    }
    bilan.lus++;
    const { paires, sansDemande } = pairesDuFil(fil, o.boite, nosEnvois(await nosEnvoisDuFil(o.db, cible.id)));
    bilan.sansDemande += sansDemande;
    for (const p of paires) {
      bilan.reponses++;
      const r = lireReponseEquipe({ ...p, service }, produits, o.maintenant, noteeDuFil === null ? undefined : { question: noteeDuFil.question, produitId: noteeDuFil.produitId });
      for (const e of ECARTS_PHRASE) bilan.ecarts[e] += r.ecarts[e];
      if (!r.ok) { bilan.refus[r.refus]++; continue; }
      bilan.retenues++;
      const i = r.information;
      const empreinte = empreinteInformation(i.question, i.reponse, i.sources);
      if (vues.has(empreinte) || connues.has(empreinte) || await empreinteBoiteConnue(o.db, empreinte)) { bilan.doublons++; continue; }
      vues.add(empreinte);
      if (!o.ecrire) { if (noteeDuFil !== null) break; continue; }
      try {
        await creerInformation(o.db, { origine: 'equipe', auteur: AUTEUR_SERVICE, ...i, questionId: noteeDuFil?.id ?? null });
        bilan.ecrites++;
        if (noteeDuFil !== null) bilan.liees++;
      } catch (e) {
        if (!(e instanceof RefusConnaissance)) throw e;
        bilan.refus.controle_base++;
        continue;
      }
      // Une question n'a qu'une réponse : la première réponse retenue de l'équipe la ferme (creerInformation la passe à `trouvee`).
      if (noteeDuFil !== null) break;
    }
    if (o.ecrire && !curseurBloque) await ecrireCurseurBoite(o.db, cible satisfies PositionBoite);
  }
  journal(`boîte : ${JSON.stringify(bilan)}`);
  return bilan;
}

// Refus permanent propre à UN fil : 4xx qui ne dit rien de la session ni du débit. 401 et 403 (jeton, droits, quota) touchent tous les fils : les sauter ferait avancer
// le curseur sur toute la boîte ; 408 et 429 passent d'eux-mêmes. 404 et 410 ont leur compte (introuvables).
const estRefusDuFil = (e: unknown): boolean => e instanceof ErreurGmail && e.statut >= 400 && e.statut < 500 && ![401, 403, 404, 408, 410, 429].includes(e.statut);

export function lireArguments(argv: string[]): { ecrire: boolean; max: number } | string {
  let ecrire = false;
  let aBlanc = false;
  let max = MAX_DEFAUT;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--ecrire') ecrire = true;
    else if (a === '--a-blanc') aBlanc = true;
    else if (a === '--max') {
      const v = argv[++i] ?? '';
      if (!/^\d{1,9}$/.test(v) || Number(v) < 1) return 'valeur invalide pour --max';
      max = Math.min(Number(v), MAX_ABSOLU);
    } else return `argument inconnu : ${a}`;
  }
  if (ecrire && aBlanc) return '--a-blanc et --ecrire s’excluent';
  return { ecrire, max };
}

const VARIABLES = ['DATABASE_URL', 'GOOGLE_REFRESH_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SAV_MAILBOX'] as const;

export async function main(argv: string[], env: Record<string, string | undefined> = process.env): Promise<number> {
  const p = lireArguments(argv);
  if (typeof p === 'string') { console.error(p); return 2; }
  const manquantes = VARIABLES.filter((n) => !env[n]?.trim());
  if (manquantes.length > 0) { console.error(`variables manquantes : ${manquantes.join(', ')}`); return 2; }
  const base = ouvrir(env.DATABASE_URL!);
  try {
    await exigerTables(base.sql as unknown as Parameters<typeof exigerTables>[0], [
      'connaissance_entrees', 'connaissance_versions', 'connaissance_questions', 'reponses_base', 'curseurs', 'parametres', 'fils', 'decisions', 'sous_categories', 'envois', 'envois_manuels',
    ]);
    // Porte lue avant d'obtenir un jeton : coupé ou arrêté, aucun appel à Google.
    const porte = await porteBoite(base.db);
    if (porte !== 'ouvert') {
      console.log(porte === 'arret' ? 'boîte : interrupteur d’arrêt actif, rien n’est lu' : 'boîte : lecture coupée (connaissance_boite_active), rien n’est lu');
      return 0;
    }
    const jeton = await accessToken(env.GOOGLE_REFRESH_TOKEN!, env.GOOGLE_CLIENT_ID!, env.GOOGLE_CLIENT_SECRET!);
    const bilan = await ingererBoite({
      db: base.db, sources: { lireFil: (id) => getThread(jeton, id) }, boite: env.SAV_MAILBOX!.trim(), maintenant: new Date(), ecrire: p.ecrire, max: p.max,
    });
    return bilan.illisibles > 0 || bilan.etat === 'quota' ? 1 : 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, () => { console.error('échec'); process.exitCode = 1; });
}
