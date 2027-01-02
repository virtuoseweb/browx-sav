// LIVREE-APRES-1225 (dossier 868, 2026-12-25) : la cliente écrit « je n'ai pas reçu ma commande » le 15, le colis est livré le 17, le service répond après : il lui a
// envoyé une attestation de non-réception. Son message ne dit rien d'un colis livré ensuite. Module pur.
import { plier, stripQuoted } from './anonymize.ts';
import type { CommandeLue, Entree } from './route/types.ts';

// Elle dit elle-même que le suivi annonce la livraison : Futurlog l'a vue plus tard que le transporteur, son message porte bien sur un colis indiqué livré.
const DIT_LIVRE = /\b(?:indiqu\w*|marqu\w*|notee?s?|affich\w*|annonc\w*|declar\w*|consider\w*|mention\w*|comme|statut|status|suivi dit|soi[- ]disant|soit[- ]disant|shows?|says?|marked|figura|consta|aparece)\b[^.!?\n]{0,60}\b(?:livree?s?|distribuee?s?|remise?s?|delivered|entregad[oa]s?|consegnat[oa])\b/;
const PAS_LIVRE = /\b(?:pas|jamais|non|not|no) (?:encore |toujours |ete |been |yet )*(?:livree?s?|distribuee?s?|remise?s?|delivered|entregad[oa]s?|consegnat[oa])\b/g;

export function ecritAvantLivraison(e: Pick<Entree, 'messages'>, c: Pick<CommandeLue, 'etat' | 'livreeConnueLe'>): boolean {
  if (c.etat !== 90 || !c.livreeConnueLe) return false;
  const dernier = Math.max(...e.messages.map((m) => Date.parse(m.recuLe)));
  const livree = Date.parse(c.livreeConnueLe);
  if (!Number.isFinite(dernier) || !Number.isFinite(livree) || dernier >= livree) return false;
  return !e.messages.some((m) => DIT_LIVRE.test(plier(stripQuoted(m.texte)).replace(PAS_LIVRE, ' ')));
}
