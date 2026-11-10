// Mots capitalisés ordinaires (salutations, titres, mots de phrase, marques et transporteurs, jours, mois).
// Liste partagée par la barrière (leak-check.ts) et le filet d'anonymisation (anonymize.ts) : les deux
// doivent juger « ordinaire » exactement les mêmes mots, sinon le filet ne serait plus un sur-ensemble.

const plierMot = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const MOTS_ORDINAIRES: ReadonlySet<string> = new Set(
  `bonjour bonsoir salut merci madame monsieur mme mlle mr mrs ms dr m cordialement hello hi hey dear je j tu il elle on nous
  vous ils elles le la les un une des du de mon ma mes ce cette ces ou où et mais donc car si ne pas oui non svp pourquoi comment
  quand que qui quel quelle est ca cela voici voila bien tres tout tous toutes pour par sur sous dans avec sans chez en au aux a
  ai as ont sont suis hola gracias buenos buenas ciao grazie buongiorno buonasera hallo danke thanks thank please the and my
  i we it is are colis colissimo prive privé mondial relay chronopost laposte poste dhl ups gls dpd shopify futurlog amazon
  paypal google gmail brow professionnel x lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril mai
  juin juillet aout septembre octobre novembre decembre monday tuesday wednesday thursday friday saturday sunday january
  february march april june july august september october november december sav service client clients merci
  union europe belgique suisse espagne italie allemagne portugal luxembourg
  point relais pickup consigne locker retrait fedex tnt inpost brt seur correos bpost postnl browx colisprive commande order
  suivi retour livraison remboursement sms instagram tiktok facebook whatsapp snapchat tracking delivered livre livree expedie expediee annule annulee traite traitee partenariat collaboration autre demande produit produits manquant erreur question sujet votre`.split(/\s+/).map(plierMot),
);

export const estOrdinaire = (mot: string): boolean => MOTS_ORDINAIRES.has(plierMot(mot.replace(/\.$/, '')));
