// Traduction en français des messages reçus dans une autre langue (TRADUCTION-1215, demande de Simon du 2026-12-15) : faite à l'avance par la
// collecte, pour que la page d'une demande montre le français sans attendre. Lecture seule de Gmail ; un appel d'IA par message, plafonné par
// collecte ; aucun envoi. Un message déjà traduit (même clé) n'est jamais retraduit ; un message déjà en français est gardé tel quel (langue `fr`)
// pour ne pas le redemander. Une erreur fatale de la clé arrête la boucle (la collecte suivante reprend).
import type { FilGmail } from '../connectors/gmail.ts';
import type { ClientEnquete } from '../core/enquete.ts';
import { MODELE_TRADUCTION, traduire } from '../core/traduction.ts';
import { cleMessageEnFrancais, texteATraduire } from '../application/lib/traduction.ts';
import type { Db } from '../store/db.ts';
import { enregistrerAppel } from '../store/appels-ia.ts';
import { francaisDeNosEnvois, garderTraduction, lireTraductions } from '../store/traductions.ts';

export const TRADUCTIONS_MAX_PAR_COLLECTE = 40;

export async function traduireMessages(db: Db, client: ClientEnquete, fils: readonly FilGmail[], maintenant: Date = new Date(), max = TRADUCTIONS_MAX_PAR_COLLECTE):
  Promise<{ traduits: number; echecs: number }> {
  const aFaire = new Map<string, string>();
  const envoyes = new Map<string, string>(); // LANGUE-CLIENTE-1230 : nos messages dans une autre langue, par clé : identifiant Gmail
  for (const f of fils) for (const m of f.messages) {
    const propre = texteATraduire(m.texte);
    if (propre === null) continue;
    const cle = cleMessageEnFrancais(propre);
    aFaire.set(cle, propre);
    if (m.labelIds.includes('SENT')) envoyes.set(cle, m.id);
  }
  if (aFaire.size === 0) return { traduits: 0, echecs: 0 };
  const deja = await lireTraductions(db, [...aFaire.keys()]).catch(() => new Map());
  const origines = await francaisDeNosEnvois(db, [...envoyes].filter(([cle]) => !deja.has(cle)).map(([, id]) => id)).catch(() => new Map());
  let traduits = 0;
  let echecs = 0;
  for (const [cle, propre] of aFaire) {
    if (deja.has(cle)) continue;
    // Le français écrit par le service, jamais une retraduction de sa traduction ; aucun appel d'IA.
    const origine = origines.get(envoyes.get(cle) ?? '');
    if (origine !== undefined && await garderTraduction(db, cle, origine, maintenant)) continue;
    if (traduits + echecs >= max) break;
    const r = await traduire(client, propre, 'fr');
    await enregistrerAppel(db, { usage: 'traduction', modele: MODELE_TRADUCTION, jetons: r.usage }).catch(() => false);
    if (r.issue !== 'ok') {
      echecs++;
      if (r.fatale) break;
      continue;
    }
    if (await garderTraduction(db, cle, { langueSource: r.langueSource, vers: 'fr', texte: r.texte }, maintenant)) traduits++;
  }
  return { traduits, echecs };
}
