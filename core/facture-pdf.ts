// Dessin PDF d'un document (core/facture.ts), mise en page des modèles Simple Invoice de Brow.X (FACTURES-1219) : logo à gauche, émetteur à
// droite ; titre et infos de commande, trait vertical, trois blocs (Expédition, Détails de la facturation, Client) ; tableau ; totaux à droite ;
// mentions ; « Termes et remarques » ; pied de page légal. A4, polices standard (aucun fichier de police), plusieurs pages si besoin.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PDFFont, PDFPage } from 'pdf-lib';
import { EMETTEUR } from './facture-emetteur.ts';
import { LOGO_PNG_BASE64 } from './facture-logo.ts';
import { piedDePage } from './facture.ts';
import type { Cellule, Document } from './facture.ts';

const A4: [number, number] = [595.28, 841.89];
const MARGE = 40;
const NOIR = rgb(0.07, 0.07, 0.07);
const GRIS = rgb(0.35, 0.35, 0.35);
const CLAIR = rgb(0.85, 0.85, 0.85);

// Les polices standard ne codent que WinAnsi : tout autre caractère devient « ? » plutôt qu'une erreur.
function propre(t: string, f: PDFFont): string {
  let s = '';
  for (const ch of t.normalize('NFC').replace(/[\u2018\u2019]/g, '\'').replace(/[\u201C\u201D]/g, '"').replace(/\u202F|\u00A0/g, ' ')) {
    try {
      f.encodeText(ch);
      s += ch;
    } catch {
      s += '?';
    }
  }
  return s;
}

// Découpe un texte en lignes qui tiennent dans `largeur`.
function couper(t: string, f: PDFFont, taille: number, largeur: number): string[] {
  const mots = propre(t, f).split(/\s+/).filter((m) => m !== '');
  const lignes: string[] = [];
  let ligne = '';
  for (const m of mots) {
    const essai = ligne === '' ? m : `${ligne} ${m}`;
    if (f.widthOfTextAtSize(essai, taille) <= largeur || ligne === '') ligne = essai;
    else {
      lignes.push(ligne);
      ligne = m;
    }
  }
  if (ligne !== '') lignes.push(ligne);
  return lignes.length === 0 ? [''] : lignes;
}

export async function dessinerDocument(d: Document): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${d.titre} ${d.numero}`);
  pdf.setAuthor(EMETTEUR.nom);
  pdf.setCreator(EMETTEUR.nom);
  pdf.setProducer(EMETTEUR.nom);
  const gras = await pdf.embedFont(StandardFonts.HelveticaBold);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const logo = await pdf.embedPng(Buffer.from(LOGO_PNG_BASE64, 'base64'));
  const largeur = A4[0] - 2 * MARGE;

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - MARGE;
  const texte = (t: string, x: number, yy: number, f: PDFFont, taille: number, couleur = NOIR): void => {
    page.drawText(propre(t, f), { x, y: yy, size: taille, font: f, color: couleur });
  };
  const aDroite = (t: string, xDroit: number, yy: number, f: PDFFont, taille: number, couleur = NOIR): void => {
    const p = propre(t, f);
    page.drawText(p, { x: xDroit - f.widthOfTextAtSize(p, taille), y: yy, size: taille, font: f, color: couleur });
  };
  const pied = (): void => {
    const lignes = couper(piedDePage(), sans, 6.5, largeur);
    lignes.forEach((l, i) => {
      const w = sans.widthOfTextAtSize(l, 6.5);
      page.drawText(l, { x: MARGE + (largeur - w) / 2, y: 22 + (lignes.length - 1 - i) * 8, size: 6.5, font: sans, color: GRIS });
    });
  };
  const nouvellePage = (): void => {
    pied();
    page = pdf.addPage(A4);
    y = A4[1] - MARGE;
  };
  const place = (h: number): void => {
    if (y - h < 48) nouvellePage();
  };

  // En-tête : émetteur à droite, logo à gauche.
  aDroite(EMETTEUR.nom, A4[0] - MARGE, y - 14, gras, 15);
  let ye = y - 32;
  for (const l of [...EMETTEUR.enTete, `TVA : ${EMETTEUR.tva}`, `SIREN : ${EMETTEUR.siren}`]) {
    aDroite(l, A4[0] - MARGE, ye, serif, 9, GRIS);
    ye -= 12;
  }
  const lw = 130;
  const lh = (logo.height / logo.width) * lw;
  page.drawImage(logo, { x: MARGE + 15, y: y - 55 - lh / 2, width: lw, height: lh });
  y -= 115;

  // Titre et infos à gauche, trait, trois blocs.
  const gauche = 175;
  const yHaut = y;
  let yg = y;
  for (const l of couper(d.titre, gras, 22, gauche - 10)) {
    texte(l, MARGE, yg - 20, gras, 22);
    yg -= 26;
  }
  yg -= 12;
  for (const i of d.infos) {
    texte(i.titre, MARGE, yg, gras, 9.5);
    texte(i.valeur, MARGE, yg - 12, serif, 9.5, GRIS);
    yg -= 30;
  }
  const xBlocs = MARGE + gauche + 12;
  const lb = (A4[0] - MARGE - xBlocs) / 3;
  let yb = yHaut;
  d.blocs.forEach((b, i) => {
    const x = xBlocs + i * lb;
    let yy = yHaut - 10;
    for (const l of couper(b.titre, gras, 9.5, lb - 8)) {
      texte(l, x, yy, gras, 9.5);
      yy -= 12;
    }
    yy -= 4;
    if (b.fort) for (const l of couper(b.fort, gras, 8.5, lb - 8)) {
      texte(l, x, yy, serif, 9);
      yy -= 11.5;
    }
    for (const ligne of b.lignes) for (const l of couper(ligne, serif, 8.5, lb - 8)) {
      texte(l, x, yy, serif, 8.5, GRIS);
      yy -= 11.5;
    }
    yb = Math.min(yb, yy);
  });
  const bas = Math.min(yg, yb) + 6;
  page.drawLine({ start: { x: MARGE + gauche, y: yHaut }, end: { x: MARGE + gauche, y: bas }, thickness: 0.8, color: NOIR });
  y = bas - 28;

  // Tableau.
  const xs: number[] = [];
  let acc = MARGE;
  for (const c of d.colonnes) {
    xs.push(acc);
    acc += c.largeur * largeur;
  }
  const enteteTableau = (): void => {
    let h = 0;
    d.colonnes.forEach((c, i) => {
      const l = couper(c.titre, gras, 8.5, c.largeur * largeur - 6);
      h = Math.max(h, l.length);
      l.forEach((t, k) => (c.droite ? aDroite(t, xs[i]! + c.largeur * largeur - 4, y - k * 10, gras, 8.5) : texte(t, xs[i]!, y - k * 10, gras, 8.5)));
    });
    y -= (h - 1) * 10 + 8;
    page.drawLine({ start: { x: MARGE, y }, end: { x: A4[0] - MARGE, y }, thickness: 1.2, color: NOIR });
    y -= 16;
  };
  enteteTableau();
  const hauteurCellule = (c: Cellule, i: number): string[][] => {
    const w = d.colonnes[i]!.largeur * largeur - 6;
    return [c.barre ? [c.barre] : [], couper(c.texte, serif, 9, w), c.sous ? couper(c.sous, serif, 8.5, w) : []];
  };
  for (const ligne of d.lignes) {
    const parts = ligne.map(hauteurCellule);
    const n = Math.max(...parts.map((p) => p[0]!.length + p[1]!.length + p[2]!.length), 1);
    const h = n * 11.5 + 11;
    if (y - h < 70) {
      nouvellePage();
      enteteTableau();
    }
    ligne.forEach((c, i) => {
      const col = d.colonnes[i]!;
      const xd = xs[i]! + col.largeur * largeur - 4;
      let yy = y;
      const [barre, corps, sous] = parts[i]!;
      for (const t of barre!) {
        const w = serif.widthOfTextAtSize(t, 9);
        const x = col.droite ? xd - w : xs[i]!;
        texte(t, x, yy, serif, 9, GRIS);
        page.drawLine({ start: { x, y: yy + 3 }, end: { x: x + w, y: yy + 3 }, thickness: 0.6, color: GRIS });
        yy -= 11.5;
      }
      for (const t of corps!) {
        col.droite ? aDroite(t, xd, yy, serif, 9) : texte(t, xs[i]!, yy, serif, 9);
        yy -= 11.5;
      }
      for (const t of sous!) {
        texte(t, xs[i]!, yy, serif, 8.5, GRIS);
        yy -= 11.5;
      }
    });
    y -= h;
    page.drawLine({ start: { x: MARGE, y: y + 8 }, end: { x: A4[0] - MARGE, y: y + 8 }, thickness: 0.5, color: CLAIR });
  }

  // Totaux à droite.
  y -= 6;
  const xTitre = A4[0] - MARGE - 85;
  const xGaucheTotaux = A4[0] - MARGE - 210;
  for (const t of d.totaux) {
    const h = t.sous ? 28 : 20;
    place(h);
    aDroite(t.titre, xTitre, y, gras, t.fort ? 10.5 : 9.5);
    if (t.sous) aDroite(t.sous, xTitre, y - 12, gras, 9);
    aDroite(t.valeur, A4[0] - MARGE, y, t.fort ? gras : serif, t.fort ? 10.5 : 9.5);
    y -= h;
    page.drawLine({ start: { x: xGaucheTotaux, y: y + 9 }, end: { x: A4[0] - MARGE, y: y + 9 }, thickness: 0.5, color: CLAIR });
  }

  // Encart (codes de raison), mentions, termes.
  y -= 10;
  if (d.encart !== null) {
    place(20 + d.encart.lignes.length * 12);
    texte(d.encart.titre, MARGE, y, sans, 9, GRIS);
    y -= 14;
    for (const l of d.encart.lignes) {
      texte(l, MARGE, y, sans, 9, GRIS);
      y -= 12;
    }
    y -= 10;
  }
  for (const m of d.mentions) {
    const l = couper(m, sans, 8, largeur);
    place(l.length * 10 + 4);
    for (const t of l) {
      texte(t, MARGE, y, sans, 8, NOIR);
      y -= 10;
    }
    y -= 4;
  }
  const termes = couper(d.termes, serif, 9, largeur * 0.7);
  place(26 + termes.length * 12);
  y -= 8;
  texte('TERMES ET REMARQUES', MARGE, y, gras, 10);
  y -= 15;
  for (const t of termes) {
    texte(t, MARGE, y, serif, 9, GRIS);
    y -= 12;
  }
  pied();
  return pdf.save({ useObjectStreams: false });
}
