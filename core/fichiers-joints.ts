// Fichiers que l'équipe joint à une réponse (DOCUMENTS-EQUIPE-1228) : liste fermée de types, tailles, nom envoyé. Règles pures, sans import : les mêmes dans le
// navigateur (refus avant l'envoi, le texte écrit reste) et sur le serveur. Le type vient du contenu et de l'extension, jamais de ce que le navigateur annonce.
export const FICHIERS_MAX_OCTETS = 4_000_000; // fichiers choisis sur l'ordinateur, ensemble (Vercel : 4,5 Mo par requête) ; aussi le maximum d'un document de la liste
export const PIECES_MAX_OCTETS = 15_000_000; // tous les documents d'une réponse : Gmail envoie 25 Mo au plus, et l'encodage en ajoute un tiers
export const DOCUMENTS_MAX = 10;

const TYPES: Readonly<Record<string, string>> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', txt: 'text/plain', csv: 'text/csv',
};
export const FICHIERS_ACCEPTES = ['jpeg', ...Object.keys(TYPES)].map((e) => `.${e}`).join(',');
const extensionDuType = (type: string): string | undefined => Object.keys(TYPES).find((e) => TYPES[e] === type);

const latin = (o: Uint8Array, debut: number, fin: number): string => String.fromCharCode(...o.subarray(debut, fin));
const commence = (o: Uint8Array, debut: readonly number[]): boolean => o.length >= debut.length && debut.every((b, i) => o[i] === b);
function contient(o: Uint8Array, mot: string): boolean {
  const c = [...mot].map((x) => x.charCodeAt(0));
  for (let i = o.indexOf(c[0]!); i !== -1; i = o.indexOf(c[0]!, i + 1)) if (c.every((b, k) => o[i + k] === b)) return true;
  return false;
}

// Une photo porte souvent la mauvaise extension (WebP nommé .jpg) : son contenu dit son vrai type.
function image(o: Uint8Array): string | null {
  if (commence(o, [0xff, 0xd8, 0xff])) return 'jpg';
  if (commence(o, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (latin(o, 0, 4) === 'GIF8') return 'gif';
  if (latin(o, 0, 4) === 'RIFF' && latin(o, 8, 12) === 'WEBP') return 'webp';
  if (latin(o, 4, 8) === 'ftyp' && /^(?:hei[cxms]|hev[cxms]|mif1|msf1)$/.test(latin(o, 8, 12))) return 'heic';
  return null;
}
// Word et Excel récents, LibreOffice : une archive, reconnue à ce qu'elle contient ; une archive ordinaire ou des macros sont refusées.
const officeXml = (o: Uint8Array, dossier: string): boolean =>
  commence(o, [0x50, 0x4b, 0x03, 0x04]) && contient(o, '[Content_Types].xml') && contient(o, dossier) && !contient(o, 'vbaProject.bin');
const openDocument = (o: Uint8Array, type: string): boolean => commence(o, [0x50, 0x4b, 0x03, 0x04]) && latin(o, 30, 38 + type.length) === `mimetype${type}`;
const ancienOffice = (o: Uint8Array): boolean => commence(o, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
// Texte : aucune signature ; un octet nul (hors UTF-16, qu'Excel écrit), une page web, un dessin ou un script ne sont pas du texte.
function texteSimple(o: Uint8Array): boolean {
  const utf16 = commence(o, [0xff, 0xfe]) || commence(o, [0xfe, 0xff]);
  if (!utf16 && o.includes(0)) return false;
  return !/^(?:#!|%PDF-|<(?:!doctype|!--|\?xml|html|head|body|svg|script)\b|<!--)/i.test(latin(o, 0, 512).replace(/[\0ÿþ]|ï»¿/g, '').trimStart());
}

function extensionReelle(ext: string, o: Uint8Array): string | null {
  switch (ext) {
    case 'pdf': return latin(o, 0, 5) === '%PDF-' ? ext : null;
    case 'jpeg': case 'jpg': case 'png': case 'webp': case 'gif': case 'heic': return image(o);
    case 'docx': return officeXml(o, 'word/') ? ext : null;
    case 'xlsx': return officeXml(o, 'xl/') ? ext : null;
    case 'odt': case 'ods': return openDocument(o, TYPES[ext]!) ? ext : null;
    case 'doc': case 'xls': return ancienOffice(o) ? ext : null;
    case 'txt': case 'csv': return texteSimple(o) ? ext : null;
    default: return null;
  }
}

// Nom envoyé à la cliente : lettres sans accent, chiffres, tirets, une seule extension (« Devis été (1).pdf » devient « Devis-ete-1.pdf »).
function nomEnvoye(base: string, ext: string): string {
  const net = base.replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9_]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '');
  return `${net === '' ? 'document' : net}.${ext}`;
}
export const nomDuDocument = (titre: string, type: string): string => nomEnvoye(titre, extensionDuType(type) ?? 'pdf');
export const titreDuFichier = (nom: string): string => nom.replace(/\.[^.]*$/, '').replace(/[\s_]+/g, ' ').trim().slice(0, 80);

export type CodeRefusFichier = 'fichier_type_refuse' | 'fichier_vide' | 'fichiers_trop_lourds';
export type FichierControle = { ok: true; nom: string; type: string } | { ok: false; code: CodeRefusFichier };
export function controlerFichier(nom: string, octets: Uint8Array): FichierControle {
  if (octets.length === 0) return { ok: false, code: 'fichier_vide' };
  if (octets.length > FICHIERS_MAX_OCTETS) return { ok: false, code: 'fichiers_trop_lourds' };
  const m = /^(.*)\.([a-z0-9]+)$/is.exec(nom.trim());
  const ext = m === null ? null : extensionReelle(m[2]!.toLowerCase(), octets);
  return ext === null ? { ok: false, code: 'fichier_type_refuse' } : { ok: true, nom: nomEnvoye(m![1]!, ext), type: TYPES[ext]! };
}
