// Écriture d'un classeur .xlsx sans dépendance : un zip aux entrées « stored » (sans compression), le crc 32 de Node (zlib.crc32, Node ≥ 22.2),
// des chaînes en ligne (t="inlineStr", jamais évaluées comme formule par Excel) et des nombres en cellules numériques. Aucune donnée n'est lue ici.
import { crc32 } from 'node:zlib';

export type FormatNombre = 'euros' | 'pourcent';
// Texte, nombre brut, nombre formaté (euros : 2 décimales ; pourcent : 0,0 %, valeur en fraction), vide.
export type CelluleXlsx = string | number | { n: number; format: FormatNombre } | null;
export interface FeuilleXlsx { nom: string; lignes: readonly (readonly CelluleXlsx[])[]; largeurs?: readonly number[] }

const encodeur = new TextEncoder();
const octets = (t: string): Uint8Array => encodeur.encode(t);

// Caractères interdits en XML 1.0 retirés, puis les cinq caractères réservés échappés.
export function echapperXml(t: string): string {
  return t
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function lettreColonne(i: number): string {
  let n = i + 1;
  let s = '';
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const STYLE: Record<FormatNombre, number> = { euros: 1, pourcent: 2 };

function celluleXml(c: CelluleXlsx, col: number, rang: number): string {
  if (c === null) return '';
  const ref = `${lettreColonne(col)}${rang}`;
  if (typeof c === 'string') return c === '' ? '' : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${echapperXml(c)}</t></is></c>`;
  const n = typeof c === 'number' ? c : c.n;
  if (!Number.isFinite(n)) return '';
  const s = typeof c === 'number' ? '' : ` s="${STYLE[c.format]}"`;
  return `<c r="${ref}"${s}><v>${n}</v></c>`;
}

function feuilleXml(f: FeuilleXlsx): string {
  const cols = f.largeurs && f.largeurs.length > 0
    ? `<cols>${f.largeurs.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const rangs = f.lignes.map((l, i) => `<row r="${i + 1}">${l.map((c, j) => celluleXml(c, j, i + 1)).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rangs}</sheetData></worksheet>`;
}

const NOM_INTERDIT = /[\[\]:*?/\\]/;
function verifierNom(nom: string): void {
  if (nom.length === 0 || nom.length > 31 || NOM_INTERDIT.test(nom)) throw new Error('nom de feuille illisible');
}

const ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function fichiersDuClasseur(feuilles: readonly FeuilleXlsx[]): { nom: string; contenu: Uint8Array }[] {
  if (feuilles.length === 0) throw new Error('classeur sans feuille');
  const noms = new Set<string>();
  for (const f of feuilles) {
    verifierNom(f.nom);
    if (noms.has(f.nom.toLowerCase())) throw new Error('nom de feuille en double');
    noms.add(f.nom.toLowerCase());
  }
  const types = `${ENTETE_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`;
  const racine = `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const classeur = `${ENTETE_XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${feuilles.map((f, i) => `<sheet name="${echapperXml(f.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const liens = `${ENTETE_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${feuilles.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  // styles : 0 général, 1 euros (2 décimales, séparateur de milliers), 2 pourcentage à une décimale
  const styles = `${ENTETE_XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;
  return [
    { nom: '[Content_Types].xml', contenu: octets(types) },
    { nom: '_rels/.rels', contenu: octets(racine) },
    { nom: 'xl/workbook.xml', contenu: octets(classeur) },
    { nom: 'xl/_rels/workbook.xml.rels', contenu: octets(liens) },
    { nom: 'xl/styles.xml', contenu: octets(styles) },
    ...feuilles.map((f, i) => ({ nom: `xl/worksheets/sheet${i + 1}.xml`, contenu: octets(feuilleXml(f)) })),
  ];
}

const u16 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff];
const u32 = (v: number): number[] => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
// Horodatage MS-DOS fixe (1980-01-01 00:00) : le fichier ne dépend pas de l'horloge.
const DOS_HEURE = 0;
const DOS_DATE = 0x0021;

// Zip aux entrées stored (méthode 0), noms en UTF-8 (drapeau 0x0800). Taille limitée à 4 Gio (pas de zip64) : un rapport mensuel en est très loin.
export function zipStored(entrees: readonly { nom: string; contenu: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const centrale: Uint8Array[] = [];
  let decalage = 0;
  for (const e of entrees) {
    const nom = octets(e.nom);
    const crc = crc32(e.contenu) >>> 0;
    const taille = e.contenu.length;
    if (taille >= 0xffffffff || decalage >= 0xffffffff) throw new Error('archive trop grande');
    const local = Uint8Array.from([...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(DOS_HEURE), ...u16(DOS_DATE), ...u32(crc), ...u32(taille), ...u32(taille), ...u16(nom.length), ...u16(0)]);
    parts.push(local, nom, e.contenu);
    centrale.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(DOS_HEURE), ...u16(DOS_DATE), ...u32(crc), ...u32(taille), ...u32(taille), ...u16(nom.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(decalage)]), nom);
    decalage += local.length + nom.length + taille;
  }
  const tailleCentrale = centrale.reduce((s, p) => s + p.length, 0);
  const fin = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entrees.length), ...u16(entrees.length), ...u32(tailleCentrale), ...u32(decalage), ...u16(0)]);
  const tout = [...parts, ...centrale, fin];
  const sortie = new Uint8Array(tout.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of tout) { sortie.set(p, o); o += p.length; }
  return sortie;
}

export function classeurXlsx(feuilles: readonly FeuilleXlsx[]): Uint8Array {
  return zipStored(fichiersDuClasseur(feuilles));
}

export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
