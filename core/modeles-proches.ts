// MODELES-PROCHES-1219 (Brow.X, 2026-12-19 : « lorsqu'un message type n'existe pas il prend en compte l'ensemble des messages types + base de
// connaissance sans tout charger inutilement en cherchant intelligemment les modèles qui pourraient être pertinents puis il crée sa réponse »).
// Recherche lexicale, sans appel : les quelques modèles de Brow.X dont le texte recoupe le plus le message, remis au rédacteur de la voie C et à son
// juge comme une donnée (jamais une consigne). Le rédacteur reprend leurs mots et leurs règles ; les contrôles du code et le juge restent les mêmes.
// Module pur : le texte des modèles est écrit par Brow.X (templates/), rendu sans variable, sans lien, sans salutation ni signature.

export interface ModeleIndexe { code: string; titre: string; texte: string; mots: ReadonlySet<string> }
export interface IndexModeles { modeles: readonly ModeleIndexe[]; poids: ReadonlyMap<string, number> }

export const MODELES_PROCHES_MAX = 4;
export const MODELE_PROCHE_TEXTE_MAX = 700;
export const SCORE_MIN = 6; // en dessous, le recoupement est du bruit (un ou deux mots communs)
const MOT_MIN = 4;

const VIDES = new Set(('bonjour bonsoir merci votre vous nous avec pour dans cette avez avons etre sont mais plus tout tous toute comme bien belle journee equipe'
  + ' brow professionnel message cordialement madame monsieur aussi alors donc encore tres fait faire peut peux veux voudrais souhaite aimerais savoir'
  + ' depuis apres avant elle elles leur leurs notre cela ceci ainsi quand dont sans sous entre').split(' '));

const plier = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Racine grossière : pluriels et accords retirés, pour que « factures » recoupe « facture » et « annulée » « annuler » (cinq premières lettres).
const racine = (m: string): string => (m.length > 5 ? m.slice(0, 5) : m.replace(/(?:es|s|e)$/, ''));
export function motsDe(texte: string): Set<string> {
  const mots = new Set<string>();
  for (const m of plier(texte).split(/[^a-z0-9]+/)) if (m.length >= MOT_MIN && !VIDES.has(m) && !/^\d+$/.test(m)) mots.add(racine(m));
  return mots;
}

const LIEN = /https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+/gi;
// Corps du modèle tel que le rédacteur peut le lire : le seul bloc de code du fichier, sans salutation ni fin, variables et liens remplacés par un mot neutre.
export function corpsLisible(md: string): string | null {
  const blocs = [...md.matchAll(/^```[^\n]*\n([\s\S]*?)\n```$/gm)].map((m) => m[1]!);
  if (blocs.length !== 1) return null;
  const lignes = blocs[0]!.split('\n').map((l) => l.trim()).filter((l) => l !== ''
    && !/^Bonjour\b/.test(l) && !/^L[’']équipe Brow\.X/.test(l) && !/^Belle (?:journée|soirée)/.test(l) && !/^Merci pour votre message\.?$/.test(l));
  const texte = lignes.join(' ').replace(LIEN, '(lien)').replace(/\{[A-Za-z_:]+\}/g, '(valeur)').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim();
  return texte === '' ? null : texte.slice(0, MODELE_PROCHE_TEXTE_MAX);
}
const titreDe = (md: string): string => (/^# (.+)$/m.exec(md)?.[1] ?? '').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

// REPONSES-GESTES-1225 : elles disent une action faite par une personne (remboursé, renvoyé, annulé) ; lues comme exemple, elles pousseraient l'IA à l'affirmer.
export const MODELES_ACTION_FAITE: readonly string[] = ['T196', 'T197', 'T198', 'T199'];
export function indexerModeles(toutes: readonly { code: string; md: string }[]): IndexModeles {
  const sources = toutes.filter((x) => !MODELES_ACTION_FAITE.includes(x.code));
  const modeles: ModeleIndexe[] = [];
  for (const s of sources) {
    const texte = corpsLisible(s.md);
    if (texte === null) continue;
    const titre = titreDe(s.md);
    modeles.push({ code: s.code, titre, texte, mots: motsDe(`${titre} ${texte}`) });
  }
  const frequence = new Map<string, number>();
  for (const m of modeles) for (const mot of m.mots) frequence.set(mot, (frequence.get(mot) ?? 0) + 1);
  const poids = new Map<string, number>();
  for (const [mot, n] of frequence) poids.set(mot, Math.log(1 + modeles.length / n));
  return { modeles, poids };
}

// Les `max` modèles les plus proches du message, du plus proche au moins proche ; aucun sous SCORE_MIN. Ordre stable (score, puis code).
export function modelesProches(index: IndexModeles, message: string, max = MODELES_PROCHES_MAX): { code: string; titre: string; texte: string; score: number }[] {
  const mots = motsDe(message);
  if (mots.size === 0) return [];
  const notes = index.modeles.map((m) => {
    let score = 0;
    for (const mot of mots) if (m.mots.has(mot)) score += index.poids.get(mot) ?? 0;
    return { code: m.code, titre: m.titre, texte: m.texte, score };
  });
  return notes.filter((n) => n.score >= SCORE_MIN).sort((a, b) => b.score - a.score || a.code.localeCompare(b.code)).slice(0, max);
}

// Bloc remis au rédacteur et au juge ; undefined quand rien n'est assez proche (aucun bloc, aucun jeton de plus).
export function blocModelesProches(index: IndexModeles, message: string, max = MODELES_PROCHES_MAX): { texte: string; codes: string[] } | undefined {
  const proches = modelesProches(index, message, max);
  if (proches.length === 0) return undefined;
  return { texte: proches.map((p) => `[${p.code}] ${p.titre}\n${p.texte}`).join('\n\n'), codes: proches.map((p) => p.code) };
}
