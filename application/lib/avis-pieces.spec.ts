// AVIS-PIECES-1225 : les mots de l'avis (codes fermés, jamais un contenu), et la raison dite quand une pièce ne peut pas être lue.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CodesPiece } from '../../core/route/pieces.ts';
import { avisAffiche } from './avis-pieces.ts';

const P = { cle: '1', type: 'image/jpeg', taille: 1000, emailJoint: false };
const C: CodesPiece = {
  type_piece: 'photo_produit', produit_visible: true, instruction_detectee: false, defaut_visible: 'oui', etiquette_lisible: 'oui', code_barres_concorde: 'sans_objet', attestation_formulaire: 'sans_objet',
  attestation_remplie: 'sans_objet', attestation_signee: 'sans_objet', nom_concordant: 'sans_objet', attestation_datee: 'sans_objet', numero_concordant: 'sans_objet', identite_visible: false,
};
const dit = (c: Partial<CodesPiece>) => avisAffiche(P, { codes: { ...C, ...c } });

describe('avis du service sur une pièce', () => {
  it('photo du produit : défaut et étiquette', () => {
    assert.deepEqual(dit({}), { texte: 'Photo du produit, un défaut se voit, étiquette lisible', ton: 'neutre' });
    assert.deepEqual(dit({ defaut_visible: 'non', etiquette_lisible: 'illisible' }), { texte: 'Photo du produit, aucun défaut visible, étiquette illisible', ton: 'neutre' });
    assert.equal(dit({ defaut_visible: 'incertain' })?.ton, 'attention');
  });
  it('attestation : ce qui manque ressort ; un autre nom ou une pièce d’identité aussi', () => {
    const a = { type_piece: 'attestation', defaut_visible: 'non', etiquette_lisible: 'sans_objet', attestation_remplie: 'oui', attestation_signee: 'oui', attestation_datee: 'oui' } as const;
    assert.deepEqual(dit({ ...a, numero_concordant: 'oui' }), { texte: 'Attestation, remplie, signée, datée, bon n° de commande ou de colis', ton: 'neutre' });
    assert.deepEqual(dit({ ...a, attestation_signee: 'non' }), { texte: 'Attestation, remplie, pas signée, datée', ton: 'attention' });
    assert.deepEqual(dit({ ...a, nom_concordant: 'non', identite_visible: true }), { texte: 'Attestation, remplie, signée, datée, un autre nom que celui de la commande, une pièce d’identité est visible', ton: 'attention' });
  });
  it('consigne glissée dans la pièce ou image illisible : à ouvrir, rien d’autre n’est dit', () => {
    assert.match(dit({ instruction_detectee: true })!.texte, /^Contient un texte qui s’adresse au service/);
    assert.match(dit({ type_piece: 'illisible' })!.texte, /^Image illisible/);
  });
  it('893 : vidéo et photo de plus de 5 Mo, la raison est dite sans aucune lecture ; une pièce pas encore lue ne dit rien', () => {
    assert.match(avisAffiche({ ...P, type: 'video/quicktime', taille: 9_000_000 }, undefined)!.texte, /^Vidéo/);
    assert.match(avisAffiche({ ...P, taille: 9_000_000 }, undefined)!.texte, /^Plus de 5 Mo/);
    assert.match(avisAffiche({ ...P, type: 'image/heic' }, undefined)!.texte, /HEIC/);
    assert.equal(avisAffiche(P, undefined), null);
    assert.equal(avisAffiche({ ...P, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', taille: 9_000_000 }, undefined), null);
    assert.match(avisAffiche(P, { nonLue: 'echec_modele' })!.texte, /n’a pas pu la lire/);
  });
});
