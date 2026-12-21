// « Ce qui n'a pas pu être fait » dans Aujourd'hui (REPRISES-API-1215, demande de Simon du 2026-12-15 : « l'indiquer clairement et indiquer quand le
// retry va se faire à nouveau et combien de try on a déjà fait »). Une phrase par prestataire en panne (reprises ouvertes, store/reprises-api.ts) et une
// pour un passage en échec. Fonction pure : la page lit, ce module écrit les phrases.
import { heure } from './demandes.ts';
import type { RepriseOuverte } from '../../store/reprises-api.ts';

const NOMS: Record<string, string> = { gmail: 'Gmail', shopify: 'Shopify', futurlog: 'Futurlog', claude: 'L’IA (Claude)' };
const CODES: Record<string, string> = {
  reseau: 'réseau coupé ou trop lent', invalid_grant: 'accès refusé, à reconnecter', PERMISSION_DENIED: 'accès refusé',
  RESOURCE_EXHAUSTED: 'quota dépassé', rateLimitExceeded: 'quota dépassé', userRateLimitExceeded: 'quota dépassé', UNAVAILABLE: 'service indisponible',
  backendError: 'service indisponible', quota: 'quota dépassé', notFound: 'conversation supprimée dans Gmail',
};
// Lectures du passage réessayées (store/reprises-api.ts lectureAvecReprise) : leur nom pour l'équipe.
const LECTURES: Record<string, string> = { expeditions: 'le suivi des colis', erreurs_commandes: 'les commandes en erreur', commandes: 'les commandes' };
const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' });
const quand = (d: Date, maintenant: Date): string =>
  jour.format(d) === jour.format(maintenant) ? `aujourd’hui vers ${heure(d)}` : `${jour.format(d)} vers ${heure(d)}`;

export interface PhraseReprise { source: string; phrase: string; detail: string }

export function phrasesReprises(ouvertes: readonly RepriseOuverte[], maintenant: Date): PhraseReprise[] {
  const parSource = new Map<string, RepriseOuverte[]>();
  for (const r of ouvertes) parSource.set(r.source, [...(parSource.get(r.source) ?? []), r]);
  return [...parSource.entries()].map(([source, rs]) => {
    const nom = NOMS[source] ?? source;
    const acces = rs.some((r) => r.objet === 'acces' || r.objet === 'liste');
    const objets = rs.filter((r) => r.objet !== 'acces' && r.objet !== 'liste');
    const lectures = [...new Set(objets.map((r) => LECTURES[r.objet]).filter((x): x is string => x !== undefined))];
    const quoi = acces && objets.length === 0 ? 'ne répond pas'
      : source !== 'gmail' && lectures.length > 0 ? `${lectures.join(', ')} n’${lectures.length > 1 ? 'ont' : 'a'} pas pu être lu${lectures.length > 1 ? 's' : ''}`
        : `${objets.length} conversation${objets.length > 1 ? 's' : ''} n’${objets.length > 1 ? 'ont' : 'a'} pas pu être lue${objets.length > 1 ? 's' : ''}`;
    const essais = Math.max(...rs.map((r) => r.essais));
    const prochains = rs.map((r) => r.prochainEssaiLe).filter((d): d is Date => d !== null).sort((a, b) => a.getTime() - b.getTime());
    const codes = [...new Set(rs.map((r) => r.code).filter((c): c is string => c !== null).map((c) => CODES[c] ?? 'erreur du service'))];
    const depuis = new Date(Math.min(...rs.map((r) => r.premierEchecLe.getTime())));
    return {
      source,
      phrase: `${nom} : ${quoi} malgré ${essais} essai${essais > 1 ? 's' : ''}.${prochains[0] ? ` Prochain essai ${quand(prochains[0], maintenant)}.` : ''}`,
      detail: `En panne depuis ${quand(depuis, maintenant)}${codes.length > 0 ? ` (${codes.join(', ')})` : ''}. Réessai automatique, rien à faire de votre côté tant que le nombre d’essais reste bas.`,
    };
  });
}

// Dernier passage planifié en échec (« tournée » pour l'équipe) : ce qui n'a pas été lu ni envoyé l'est au suivant.
export function phrasePassageEnEchec(p: { debut: Date; erreur: string | null } | null, prochain: Date, maintenant: Date): string | null {
  if (p === null) return null;
  const cause = p.erreur === null ? null : /reseau|timeout|fetch|ECONN/i.test(p.erreur) ? 'réseau coupé ou trop lent' : /quota|429/i.test(p.erreur) ? 'quota dépassé' : null;
  return `La tournée de ${quand(p.debut, maintenant).replace('aujourd’hui vers ', '')} a échoué${cause ? ` (${cause})` : ''} : les messages non lus et les réponses non envoyées seront repris à la tournée suivante, ${quand(prochain, maintenant)}.`;
}

// Fils abandonnés depuis un jour (supprimés dans Gmail) : dits une fois avec leur explication, aucun nouvel essai, nommés avec leur demande.
export function phraseAbandons(n: number): string | null {
  return n === 0 ? null
    : `${n} conversation${n > 1 ? 's ont' : ' a'} été supprimée${n > 1 ? 's' : ''} dans Gmail : ${n > 1 ? 'leur' : 'son'} texte n’existe plus, le service ne ${n > 1 ? 'les' : 'la'} relit plus. Rien ne se perd côté service : ouvrez la demande pour la régler si besoin.`;
}

export const REPRISES = { ouvrirDemande: 'Ouvrir la demande', clienteInconnue: 'Conversation sans demande',
  facturesEnEchec: (n: number) => `${n} facture${n > 1 ? 's ne sont' : ' n’est'} peut-être pas partie${n > 1 ? 's' : ''}. Vérifiez dans Gmail, dossier Envoyés :` } as const;
