// Références de commande portées par les liens et les notifications d'un message (corps et citations). Pour la vue et la recherche de commande
// SEULEMENT : jamais une décision d'envoi (l'extracteur strict du routeur, core/route/numero.ts, reste seul à agir ; le test vérifie qu'aucun
// import ne relie ce module à core/route*). Aucune dépendance. Le texte est une donnée non fiable : borné, motifs ancrés, rien n'est exécuté.
//
// Trois sources fermées :
//  - lien_futurlog : tracking.futurlog.com/<boutique>/<n° de commande>/<…>/<…> ;
//  - lien_facture : paramètre ids= d'un lien /apps/download?…template_type=invoice (identifiant Shopify numérique de la commande), y compris
//    derrière une redirection de suivi (track.pstmrk.it/…/<lien encodé>/…) : le lien est décodé avant lecture ;
//  - notification_citee : « Commande #16724 », « Pedido #16724 », « Order #16724 ».
// Aucune forme de lien de statut Shopify n'existe dans le code : aucune n'est devinée.

export type SourceReference = 'lien_futurlog' | 'lien_facture' | 'notification_citee';
export type TypeReference = 'numero_commande' | 'id_shopify';
export interface Reference { source: SourceReference; type: TypeReference; valeur: string }

export const TEXTE_MAX = 200_000;
export const REFERENCES_MAX = 20;
export const MESSAGES_MAX = 200;

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const FUTURLOG_RE = /(?:^|[^a-z0-9.-])tracking\.futurlog\.com\/[A-Za-z0-9._%-]{1,80}\/(\d{5,7})\/\d{1,12}\/\d{1,12}(?![\d])/gi;
const NOTIFICATION_RE = /(?<![\p{L}\p{N}])(?:commande|pedido|order)[ \t ]*#[ \t ]?(\d{5,7})(?![.,]?\d)/giu;

// Retire les marques de citation en tête de ligne (« > », « >> »).
const sansCitation = (texte: string): string => texte.replace(/^[ \t]*(?:>[ \t]?)+/gm, '');

// Décodage en pourcentage, deux passes au plus, jeton par jeton : un « % » isolé ne fait pas échouer le reste.
function decoder(jeton: string): string {
  let t = jeton;
  for (let i = 0; i < 2 && t.includes('%'); i++) {
    try { t = decodeURIComponent(t); } catch { t = t.replace(/%([0-9a-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))); }
  }
  return t;
}

export function referencesDuMessage(texte: string): Reference[] {
  const brut = sansCitation(texte.slice(0, TEXTE_MAX));
  const vues = new Set<string>();
  const out: Reference[] = [];
  const ajouter = (source: SourceReference, type: TypeReference, valeur: string): void => {
    const k = `${source}:${type}:${valeur}`;
    if (out.length >= REFERENCES_MAX || vues.has(k)) return;
    vues.add(k);
    out.push({ source, type, valeur });
  };
  for (const m of brut.matchAll(URL_RE)) {
    const lien = decoder(m[0]);
    for (const f of lien.matchAll(FUTURLOG_RE)) ajouter('lien_futurlog', 'numero_commande', f[1]!);
    if (/\/apps\/download\?/i.test(lien) && /[?&]template_type=invoice(?![a-z_])/i.test(lien)) {
      const ids = /[?&]ids=([\d,]{8,200})/i.exec(lien);
      for (const id of (ids?.[1] ?? '').split(',')) if (/^\d{8,20}$/.test(id)) ajouter('lien_facture', 'id_shopify', id);
    }
  }
  // Les notifications se lisent hors des liens (un chiffre dans une adresse n'est pas une commande).
  for (const n of brut.replace(URL_RE, ' ').matchAll(NOTIFICATION_RE)) ajouter('notification_citee', 'numero_commande', n[1]!);
  return out;
}

// Toutes les références d'une conversation (messages de la cliente et de l'équipe), sans doublon de (source, type, valeur).
export function referencesDuDossier(messages: readonly { texte: string }[]): Reference[] {
  const vues = new Set<string>();
  const out: Reference[] = [];
  for (const m of messages.slice(0, MESSAGES_MAX)) {
    for (const r of referencesDuMessage(m.texte)) {
      const k = `${r.source}:${r.type}:${r.valeur}`;
      if (vues.has(k) || out.length >= REFERENCES_MAX) continue;
      vues.add(k);
      out.push(r);
    }
  }
  return out;
}
