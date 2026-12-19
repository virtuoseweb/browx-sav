// Passages laissés à compléter par l'équipe dans un texte écrit par l'IA (« [à compléter : …] », « [adresse à compléter] ») : signalés sous le champ
// et refusés à l'envoi tant qu'il en reste (AIDE-FUTURLOG-1219). Module sans dépendance : lu aussi par le navigateur.
export const resteACompleter = (t: string): boolean => /\[[^\]\n]{0,60}à compléter[^\]\n]{0,200}\]/i.test(t);
