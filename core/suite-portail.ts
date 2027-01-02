// SUITE-PORTAIL-1223 (Simon, 2026-12-23 : « être en attente d'une réponse futurlog puis répondre quand on a une réponse […] si futurlog dis ok on regarde ce n'est qu'une réponse
// automatique on attend la vrai réponse puis on réenvoi un email même si entre temps la cliente n'a pas répondu pour la tenir informé ») : tri, en code et avant tout
// appel à l'IA, de ce que Futurlog écrit sur un ticket. Le statut du ticket ne distingue rien (mesure du 2026-12-23 : « attente » et « résolu » portent les deux
// sortes) : seul le texte est lu. Liste fermée : sans nouvelle reconnue du colis, rien ne part (`accuse`), le ticket reste suivi et l'équipe le voit.
//  - `equipe` : question ou consigne à l'équipe, commande de renvoi à faire, annulation, colis perdu, contestation refusée : une personne décide d'abord ;
//  - `interne` : indemnisation, avoir, facture, stock : entre Brow.X et Futurlog, jamais dit à la cliente ;
//  - `accuse` : « je fais la demande », « je reviens vers vous », « toujours en cours » : on attend la vraie réponse ;
//  - `nouvelle` : un fait sur le colis ; l'IA écrit la suite et peut encore s'abstenir, le juge peut encore refuser (core/redaction.ts redigerSuiteFuturlog).
import { lire as lireLexiques } from './route/lexiques.ts';
import { plier } from './route/texte.ts';

export type SorteReponseFuturlog = 'vide' | 'equipe' | 'interne' | 'accuse' | 'nouvelle';

// Signature de l'agent, coupée avant la lecture (« Bien cordialement, Equipe Supply Chain et Support Client … », « Prénom Nom Responsable Supply Chain … »).
// Sensible à la casse : « Le transporteur est responsable du colis perdu », « une personne chargée du dossier » sont du texte, pas une signature (relecture du 2026-12-23).
const SIGNATURE = /\s(?:(?:[Tt]r[eè]s )?(?:[Bb]ien )?[Cc]ordialement\b|\p{Lu}[\p{L}'’-]+ \p{Lu}[\p{L}'’-]+\s+(?:Responsable|Account Manager|Charg[ée]e?)\b|[EÉ]quipe Supply Chain\b)[\s\S]*$/u;
export const sansSignatureFuturlog = (texte: string): string => ` ${texte.replace(/\r/g, '')}`.replace(SIGNATURE, '').trim();
const phrases = (texte: string): string[] => sansSignatureFuturlog(texte).split(/(?<=[.!…])\s+|\n+/).map((x) => plier(x).trim()).filter((x) => /[a-z]/.test(x));

// Écrits sur le texte plié (sans accent ni apostrophe, lettres doublées réduites à une).
const FUSION = /\bticket (?:inclut desormais|est maintenant clos)\b|\bfusione dans\b/;
const INTERNE = /\b(?:un avoir|l ?avoir|votre avoir|avoir (?:aparaitra|sera|est|en cours)|factur\w*|devis|indemnis\w*|dedomag\w*|rembours\w*|en charge|frais|valeur|cout\w*|tarif\w*|stocks?|atendus?|inventaire|ruptures?|references?|ean|assemblage)\b/;
const EQUIPE = /\b(?:merci de|j ?atends (?:votre|vos)|dans l ?atente de vo\w*|(?:pouvez|pouriez|devez|avez|souhaitez|voulez) vous|vous (?:pouvez|devez|laise)|il (?:vous )?(?:faut|faudrait)|vous (?:invit|conseil)\w*|dites|comande de renvoi|dupliquer|anul\w*|perdue?s?|perte|contest\w*|litige|code pin|preuve\w*|signature|refus\w*|endomag\w*|case\w*|vole?e?s?|introuvables?|ereurs?|mauvaise?s?|autres? (?:cliente?s?|destinataires?|adrese|persone)|voisine?s?)\b/;
// Une nouvelle du colis : ce qui lui est arrivé, ou ce qui part aujourd'hui. Jamais une démarche (« je demande », « je vais voir »), sauf une nouvelle livraison demandée.
const COLIS = /\b(?:colis|comande|livraison|envoi|paquet|ele|il|le|la)\b/;
const NOUVELLE = /\b(?:livree?|deposee?|retournee?|retour (?:a l ?)?expediteur|en retour|renvoyons|renvoyee?|reexpedi\w*|expediee?|expediera|retrouvee?|localisee?|bloquee? (?:en|a|au|chez|par)|debloquee?|retenue? (?:par|en|a)|en douanes?|dedouanement|remise? (?:en livraison|au transporteur)|colisee?|(?:bien )?(?:part|partira|parti|partie) (?:bien )?(?:ce|aujourd|demain|hier|le|de|en)|en (?:cours de livraison|cours d ?acheminement|route|transit|distribution|chemin)|poursui\w* son chemin|va poursouivre|relivraison|nouvele livraison|represente\w*|disponible (?:en|au|dans)|en instance|pas ete recuperee?|adrese (?:incomplete|incorecte|eronee|inexacte))\b/;
const LIVRE = /\blivree?s?\b/;
// Une nouvelle niée (« n'a pas été retrouvé », « n'est plus localisé ») n'en est pas une : une personne la lit. « Pas été récupéré » dit bien où est le colis.
const NIEE = /\b(?:pas (?!ete recuper)|jamais|aucune?|n\w{0,4} (?:\w+ ){0,2}plus)\b/;
// Rien n'est encore arrivé au colis : la phrase nie, attend ou suppose.
const INCERTAIN = /\b(?:pas (?:encore|pu|de nouvele)|ne (?:pouvons|peut|peuvent|sait|savons)|s il|si (?:le|la|vous|jamais)|je vais (?:voir|verifier|regarder)|en atente|des que)\b/;

// Une nouvelle supposée (« le colis devrait être livré », « semble avoir été livré ») : personne ne sait encore, une personne lit.
const SUPPOSEE = /\b(?:(?:devr|aur|ser|pour)ai(?:t|ent)|semble\w*|aparem\w*|probablement|sans doute|normalement)\b/;

// `commande` : celle du ticket (`#19541`). Un message qui en nomme une autre parle peut-être d'une autre cliente : à l'équipe.
// `nonRecu` : la cliente dit ne pas avoir reçu un colis indiqué livré : « il est livré » n'est pas une nouvelle pour elle, une personne répond.
export function sorteReponseFuturlog(texte: string, commande: string | null, nonRecu = false): SorteReponseFuturlog {
  const lues = phrases(texte);
  if (lues.length === 0) return 'vide';
  if (lues.some((x) => FUSION.test(x))) return 'accuse'; // ticket réuni à un autre : la réponse suit là-bas
  if (lues.some((x) => INTERNE.test(x))) return 'interne';
  const numeros = [...sansSignatureFuturlog(texte).matchAll(/(?<![\p{L}\d])#?(\d{4,6})(?:BIS[BIS\d]*)?(?![\p{L}\d])/giu)].map((m) => `#${m[1]}`);
  if (sansSignatureFuturlog(texte).includes('?') || lues.some((x) => EQUIPE.test(x)) || numeros.some((n) => n !== commande) || (nonRecu && lues.some((x) => LIVRE.test(x))) ||
    lues.some((x) => NOUVELLE.test(x) && COLIS.test(x) && (SUPPOSEE.test(x) || (NIEE.test(x) && !INCERTAIN.test(x))))) return 'equipe';
  return lues.some((x) => NOUVELLE.test(x) && COLIS.test(x) && !INCERTAIN.test(x)) ? 'nouvelle' : 'accuse';
}

// La nouvelle dit le colis livré : jamais écrit à une cliente qui dit ne pas l'avoir (jobs/passage.ts, sur les mots de la conversation : la famille « non réception »
// du routeur, et ce qu'elle laisse passer : « je ne le trouve pas », « pas dans ma boîte aux lettres », « disparu », « volé »).
export const ditLivre = (texte: string): boolean => phrases(texte).some((x) => LIVRE.test(x));
export const ditNonRecu = (texte: string): boolean => lireLexiques(texte).familles.nonReception || /\b(?:trouve pas|introuvable|pas dans (?:ma|la) boite|disparue?|vole?e?|jamais (?:recu|eu|livre)\w*|rien recu)\b/.test(plier(texte));

// UNE-REPONSE-PAR-DEMANDE-1229 : elle écrit avoir reçu son colis : une nouvelle de sa livraison est dépassée, même si Futurlog le dit encore en route. « Bien reçu votre message »
// n'en parle pas ; au moindre « pas reçu », non.
const RECU = /\b(?:bien (?:recue?s?|arr?ivee?s?)|(?:j ?ai|avons|nous avons) (?:(?:deja|enfin) )?recue?s?)\b(?! (?:votre|vos|un|une|le|ce|cette|la) (?:e ?)?(?:mail|mesage|message|reponse|courriel))/;
export const ditRecu = (texte: string): boolean => RECU.test(plier(texte)) && !ditNonRecu(texte) && !/\bpas (?:encore |bien )*recu/.test(plier(texte));

// La suite écrite dit-elle la nouvelle ? Essai du 2026-12-23 sur les 18 vraies nouvelles : trois textes acceptés par le juge ne disaient rien (« nous indique des éléments »,
// « nous vérifions l'avancement »). Un e-mail sans nouvelle n'a aucune raison de partir : une phrase au moins rapporte au logisticien un fait sur le colis.
const DITE = /\b(?:va (?:bien )?partir|doit (?:bien )?partir|en entrepot|repart\w*|poursui\w*|retrouve\w*|pris en charge)\b/;
export const ditUneNouvelle = (gabarit: string): boolean => phrases(gabarit).some((x) => /\blogisticien\b/.test(x) && (NOUVELLE.test(x) || DITE.test(x)));

// UNE-REPONSE-PAR-DEMANDE-1229 : de même, et un retour demandé (dans la réponse de Futurlog, ou dans le texte que celui-ci remplacerait) n'est pas oublié : « votre commande est
// colisée » seul laisse croire qu'elle part (essai sur un cas fictif calqué sur la demande 934 : oublié 6 fois sur 8 au premier jet).
const RETOUR = /\bretours?\b/;
export const nouvelleDite = (gabarit: string, nouvelle: string): boolean => ditUneNouvelle(gabarit)
  && (!RETOUR.test(plier(nouvelle)) || phrases(gabarit).some((x) => /\blogisticien\b/.test(x) && RETOUR.test(x)));

// Ce qu'une suite peut dire d'un ticket : ses nouvelles dans l'ordre, et la clé de la plus récente (une seule suite par nouvelle). Si le dernier message de Futurlog
// attend l'équipe ou parle d'argent, rien : une personne répond d'abord, même après une nouvelle.
export interface MessageDuTicket { id: string; le: Date; texte: string }
export function nouvellesDuTicket(messages: readonly MessageDuTicket[], commande: string | null, nonRecu = false): { cle: string; le: Date; texte: string } | SorteReponseFuturlog {
  const lus = [...messages].sort((a, b) => a.le.getTime() - b.le.getTime()).map((m) => ({ ...m, sorte: sorteReponseFuturlog(m.texte, commande, nonRecu) }));
  const dernier = lus.at(-1);
  if (dernier === undefined) return 'vide';
  if (dernier.sorte === 'equipe' || dernier.sorte === 'interne') return dernier.sorte;
  const nouvelles = lus.filter((m) => m.sorte === 'nouvelle');
  const derniere = nouvelles.at(-1);
  return derniere === undefined ? dernier.sorte : { cle: derniere.id, le: derniere.le, texte: nouvelles.map((m) => sansSignatureFuturlog(m.texte)).join('\n') };
}
