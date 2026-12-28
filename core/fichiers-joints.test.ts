// Fichiers joints par l'équipe (DOCUMENTS-EQUIPE-1228) : types par le contenu, tailles, nom envoyé.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FICHIERS_ACCEPTES, FICHIERS_MAX_OCTETS, controlerFichier, nomDuDocument, titreDuFichier } from './fichiers-joints.ts';

const o = (...parties: (string | number[])[]): Uint8Array => new Uint8Array(parties.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const ODT = 'application/vnd.oasis.opendocument.text';
const PNG = o([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], 'x');
const type = (nom: string, c: Uint8Array): string => { const r = controlerFichier(nom, c); return r.ok ? `${r.nom} ${r.type}` : r.code; };

describe('controlerFichier', () => {
  it('chaque type de la liste, reconnu à son contenu', () => {
    assert.equal(type('a.PDF', o('%PDF-1.7')), 'a.pdf application/pdf');
    assert.equal(type('a.jpeg', o([0xff, 0xd8, 0xff, 0xe0])), 'a.jpg image/jpeg');
    assert.equal(type('a.png', PNG), 'a.png image/png');
    assert.equal(type('a.gif', o('GIF89a')), 'a.gif image/gif');
    assert.equal(type('a.webp', o('RIFF', [1, 0, 0, 0], 'WEBPVP8 ')), 'a.webp image/webp');
    assert.equal(type('IMG_1.HEIC', o([0, 0, 0, 24], 'ftypheic')), 'IMG_1.heic image/heic');
    assert.equal(type('a.doc', o([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), 'a.doc application/msword');
    assert.equal(type('a.docx', o(ZIP, '..[Content_Types].xml..word/document.xml')), 'a.docx application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    assert.equal(type('a.xlsx', o(ZIP, '..[Content_Types].xml..xl/workbook.xml')), 'a.xlsx application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(type('a.odt', o(ZIP, 'x'.repeat(26), `mimetype${ODT}PK`)), `a.odt ${ODT}`);
    assert.equal(type('a.txt', new Uint8Array(Buffer.from('Bonjour, é < 3'))), 'a.txt text/plain');
    assert.equal(type('a.csv', o([0xff, 0xfe], [0x61, 0x00, 0x3b, 0x00])), 'a.csv text/csv');
  });
  it('un vrai fichier Word du dépôt passe', () => {
    const c = new Uint8Array(readFileSync(new URL('../templates/pieces-jointes/attestation-honneur-gls.docx', import.meta.url)));
    assert.match(type('gls.docx', c), /wordprocessingml/);
    assert.equal(type('gls.xlsx', c), 'fichier_type_refuse', 'un Word renommé en Excel');
  });
  it('une photo à la mauvaise extension garde son vrai type', () => assert.equal(type('photo.jpg', PNG), 'photo.png image/png'));
  it('jamais d\'exécutable, page web, dessin, archive ni macros, même renommés', () => {
    const html = o('\n <!DOCTYPE html><script>');
    for (const [nom, c] of [
      ['a.exe', o('MZ')], ['a.html', html], ['a.svg', o('<svg/>')], ['a.zip', o(ZIP)], ['a.docm', o(ZIP, '[Content_Types].xml word/')], ['a', PNG], ['.pdf.exe', o('%PDF-1')],
      ['a.pdf', o('MZ', [0])], ['a.jpg', o('%PDF-1')], ['a.txt', html], ['a.txt', o('<svg xmlns="x">')], ['a.csv', o('MZ', [0x90, 0])], ['a.txt', o('#!/bin/sh')],
      ['a.docx', o(ZIP, 'une archive ordinaire')], ['a.docx', o(ZIP, '[Content_Types].xml word/ word/vbaProject.bin')], ['a.odt', o(ZIP, 'archive')], ['a.heic', o([0, 0, 0, 24], 'ftypmp42')],
    ] as [string, Uint8Array][]) assert.equal(type(nom, c), 'fichier_type_refuse', nom);
  });
  it('vide et trop lourd ont leur code', () => {
    assert.equal(type('a.pdf', o()), 'fichier_vide');
    const gros = new Uint8Array(FICHIERS_MAX_OCTETS + 1);
    gros.set(o('%PDF-'));
    assert.equal(type('a.pdf', gros), 'fichiers_trop_lourds');
    assert.equal(type('a.pdf', gros.subarray(0, FICHIERS_MAX_OCTETS)), 'a.pdf application/pdf');
  });
  it('nom envoyé : sans accent ni signe, une seule extension', () => {
    assert.equal(type('Devis été (1).pdf', o('%PDF-1')), 'Devis-ete-1.pdf application/pdf');
    assert.equal(type('facture.exe.pdf', o('%PDF-1')), 'facture-exe.pdf application/pdf');
    assert.equal(type('日本.pdf', o('%PDF-1')), 'document.pdf application/pdf');
    assert.equal(nomDuDocument('Guide d’utilisation Œil', 'image/png'), 'Guide-d-utilisation-OEil.png');
    assert.equal(titreDuFichier('guide_pure  k.v2.pdf'), 'guide pure k.v2');
  });
  it('la fenêtre de choix ne propose que la liste fermée', () => assert.equal(FICHIERS_ACCEPTES, '.jpeg,.pdf,.jpg,.png,.webp,.gif,.heic,.doc,.docx,.xls,.xlsx,.odt,.ods,.txt,.csv'));
});
