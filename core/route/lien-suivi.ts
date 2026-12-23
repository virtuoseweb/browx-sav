// Lien de suivi de T11 et T12 (docs/routage.md §5.1, tranché le 2026-11-15, à confirmer par Brow.X). Fonction pure : la source est
// Parcels[].TrackingUrl de Futurlog (connectors/futurlog.ts, urlSuivi). Le lien est inséré tel quel, jamais réécrit.
// Accepté seulement si l'URL se lit (http ou https, sans identifiants), si son nom d'hôte est exactement dans la liste fermée mesurée
// (docs/capacites-sav.md), si elle contient le n° de suivi de chaque colis, et si les colis ont un seul et même lien.

export const HOTES_SUIVI: readonly string[] = [
  'www.mondialrelay.com',
  'www.mondialrelay.fr', // lien posé par Shopify (relevé du 2026-12-23)
  'colisprive.com',
  'www.colisprive.com', // lien posé par Shopify (relevé du 2026-12-23)
  'wwwapps.ups.com',
  'www.chronopost.fr',
  'www.laposte.fr',
  'gls-group.eu',
  'www.dhl.com',
];

export type RefusLienSuivi = 'lien_suivi_absent' | 'lien_suivi_non_conforme';
export type LienSuivi = { ok: true; lien: string } | { ok: false; refus: RefusLienSuivi };

export interface ColisSuivi {
  numeroSuivi: string | null;
  url: string | null;
}

// Forme que le rendu accepte (core/modeles.ts, FORMATS.lien_suivi : source unique) : un lien que le rendu refuserait ne doit jamais être accepté ici.
export const FORMAT_LIEN_SUIVI = /^https?:\/\/[^\s{}[\]]+$/;

function hoteAutorise(url: string): boolean {
  if (!FORMAT_LIEN_SUIVI.test(url)) return false;
  // Aucun port explicite (new URL efface le port standard : lecture du texte brut).
  if (/^https?:\/\/[^/?#]*:/.test(url)) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (u.protocol === 'http:' || u.protocol === 'https:') && u.username === '' && u.password === '' && HOTES_SUIVI.includes(u.hostname);
}

// Lien de suivi reconstruit pour un colis dont seul le n° est gardé (RENVOI-SUIVI-1223 : `etats_futurlog` ne garde jamais le lien). Formes exactes des liens que
// Futurlog donne pour ces transporteurs (relevé du 2026-12-23, 60 jours). Colis Privé exige le code postal : aucun lien. Transporteur inconnu : aucun lien.
const FORMES_LIEN: readonly [string, (n: string) => string][] = [
  ['MRE_', (n) => `http://www.mondialrelay.com/public/permanent/tracking.aspx?ens=F3HOUTCH&exp=${n}`],
  ['CHR_', (n) => `http://www.chronopost.fr/expedier/inputLTNumbersNoJahia.do?listeNumeros=${n}`],
  ['COL_', (n) => `https://www.laposte.fr/outils/suivre-vos-envois?code=${n}`],
  ['UPS_', (n) => `http://wwwapps.ups.com/WebTracking/processInputRequest?HTMLVersion=5.0&loc=fr_FR&Requester=UPSHome&tracknum=${n}`],
  ['DHL_', (n) => `https://www.dhl.com/fr-fr/home/suivi.html?tracking-id=${n}&submit=1`],
  ['GLS_', (n) => `https://gls-group.eu/FR/fr/suivi-colis?match=${n}`],
];
export function lienSuiviReconstruit(transporteur: string | null, numeroSuivi: string | null): string | null {
  const n = numeroSuivi?.trim() ?? '';
  const code = transporteur?.trim().toUpperCase() ?? '';
  const forme = FORMES_LIEN.find(([prefixe]) => code.startsWith(prefixe));
  return forme === undefined || !/^[A-Za-z0-9]{6,40}$/.test(n) ? null : forme[1](n);
}

// `colis` absent ou vide : aucun lien. Un colis sans lien, parmi d'autres : absent (jamais un lien partiel).
export function lienSuiviConforme(colis: readonly ColisSuivi[] | undefined): LienSuivi {
  if (colis === undefined || colis.length === 0 || colis.some((c) => c.url === null || c.url.trim() === '')) {
    return { ok: false, refus: 'lien_suivi_absent' };
  }
  const liens = new Set(colis.map((c) => c.url!.trim()));
  if (liens.size !== 1) return { ok: false, refus: 'lien_suivi_non_conforme' };
  const lien = [...liens][0]!;
  if (!hoteAutorise(lien)) return { ok: false, refus: 'lien_suivi_non_conforme' };
  // Le n° se cherche après le nom d'hôte (chemin, requête, ancre), jamais dans l'hôte lui-même.
  const bas = lien.slice(lien.indexOf('://') + 3).replace(/^[^/?#]*/, '').toLowerCase();
  const sansNumero = colis.some((c) => c.numeroSuivi === null || c.numeroSuivi.trim() === '' || !bas.includes(c.numeroSuivi.trim().toLowerCase()));
  return sansNumero ? { ok: false, refus: 'lien_suivi_non_conforme' } : { ok: true, lien };
}
