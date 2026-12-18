// Explications des motifs (application/lib/explications-motifs.ts) : chaque motif d’exception du graphe du routeur a sa raison en clair, écrite pour l’équipe.
// Le graphe n’est importé qu’ici : le module de l’application ne doit pas tirer core/route.ts dans le paquet du navigateur.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SORTIES } from '../../core/route/graphe.ts';
import { EXPLICATIONS, explicationDe } from './explications-motifs.ts';

const MOTIFS_EXCEPTION = [...new Set(SORTIES.filter((s) => s.route === 'exception').map((s) => s.motif))].sort();
const CHAMPS = ['arret', 'manque', 'automatiser'] as const;
const toutes = Object.entries(EXPLICATIONS).flatMap(([motif, ex]) => CHAMPS.map((c) => ({ motif, champ: c, texte: ex[c] })));

describe('explications des motifs d’exception', () => {
  it('chaque motif d’exception du graphe a une explication, et aucune entrée ne sort du graphe', () => {
    assert.ok(MOTIFS_EXCEPTION.length >= 150, `graphe lu : ${MOTIFS_EXCEPTION.length} motifs`);
    const manquants = MOTIFS_EXCEPTION.filter((m) => !Object.hasOwn(EXPLICATIONS, m));
    assert.deepEqual(manquants, [], `motifs sans explication : ${manquants.join(', ')}`);
    const en_trop = Object.keys(EXPLICATIONS).filter((m) => !MOTIFS_EXCEPTION.includes(m));
    assert.deepEqual(en_trop, [], `entrées hors graphe : ${en_trop.join(', ')}`);
  });

  it('explicationDe rend l’entrée de chaque motif du graphe', () => {
    for (const m of MOTIFS_EXCEPTION) assert.equal(explicationDe(m), EXPLICATIONS[m], m);
  });

  it('aucun champ vide, chacun fini par un point', () => {
    for (const { motif, champ, texte } of toutes) {
      assert.ok(texte.trim() !== '', `${motif}.${champ} vide`);
      assert.ok(texte.endsWith('.'), `${motif}.${champ} ne finit pas par un point : ${texte}`);
      assert.ok(texte.length >= 12, `${motif}.${champ} trop court : ${texte}`);
    }
  });

  it('aucun code technique, aucun mot de l’outil : ni _, ni §, ni R12, ni T12, ni tiret cadratin, ni « Demande à lire »', () => {
    for (const { motif, champ, texte } of toutes) {
      const lieu = `${motif}.${champ} : ${texte}`;
      assert.ok(!texte.includes('_'), `trait de soulignement (${lieu})`);
      assert.ok(!texte.includes('§'), `§ (${lieu})`);
      assert.ok(!/\bR\d+/.test(texte), `règle R (${lieu})`);
      assert.ok(!/\b[TCFG]\d+\b/.test(texte), `code de modèle (${lieu})`);
      assert.ok(!/[—–]/.test(texte), `tiret long (${lieu})`);
      assert.ok(!/Demande à lire/i.test(texte), `phrase vague (${lieu})`);
      assert.ok(!/classifieur|\bombre\b|proposition|schéma|diagnostic|routeur|\bmotif|\bflux\b/i.test(texte), `mot technique (${lieu})`);
      assert.ok(!/deux lectures ne s/i.test(texte), `faux désaccord (${lieu})`);
    }
  });

  it('typographie française : apostrophe ’, espace insécable avant « : ; ? ! % » » et après « « »', () => {
    for (const { motif, champ, texte } of toutes) {
      const lieu = `${motif}.${champ} : ${texte}`;
      assert.ok(!texte.includes('\''), `apostrophe droite (${lieu})`);
      assert.ok(!/[^  ] [:;?!%»]/.test(texte), `espace ordinaire avant une ponctuation haute (${lieu})`);
      assert.ok(!/« /.test(texte), `espace ordinaire après « (${lieu})`);
      assert.ok(texte === texte.trim(), `espace en bout (${lieu})`);
      assert.ok(!/  /.test(texte), `double espace (${lieu})`);
    }
  });

  it('le désaccord entre lecteurs n’est dit que pour les vrais désaccords (divergence, manques différents)', () => {
    for (const [motif, ex] of Object.entries(EXPLICATIONS)) {
      const dit = /ne lisent pas la même/.test(ex.arret);
      const vrai = /^divergence_|^manques_differents|^precision_divergente$/.test(motif) || motif === 'divergence_numero_ab';
      if (dit) assert.ok(vrai, `${motif} parle d’un désaccord entre lecteurs`);
    }
    assert.match(EXPLICATIONS.mixed!.arret, /plusieurs demandes/);
    assert.doesNotMatch(EXPLICATIONS.mixed!.arret, /ne s’accordent pas|divergen/);
  });

  it('chaque garde-fou voulu dit « c’est voulu » : santé, consigne, fil repris, remboursement', () => {
    for (const m of ['veto_sante', 'signal_sante', 'texte_masque', 'consigne_ia', 'adresse_brow_x_reprise_humaine', 'remboursement_demande']) {
      assert.match(EXPLICATIONS[m]!.automatiser, /^Rien : c’est voulu/, m);
    }
  });

  it('sujet sans parcours : le point relais est nommé, le libellé vient de libelleIntention', () => {
    const ex = explicationDe('intention_point_relais_sans_flux');
    assert.ok(ex !== null);
    assert.match(ex.arret, /point relais/);
    // Motif d’une version antérieure du routeur, hors du graphe : le sujet est nommé par son libellé.
    const ancien = explicationDe('intention_produit_defectueux_sans_flux');
    assert.ok(ancien !== null);
    assert.match(ancien.arret, /produit défectueux/);
  });

  it('familles et signaux : une explication par motif, avec le sujet nommé', () => {
    assert.match(explicationDe('veto_annulMod')!.arret, /annulation/);
    assert.match(explicationDe('veto_livreNonRecu')!.arret, /livré mais non reçu/);
    assert.match(explicationDe('signal_parcours_deja_tente')!.arret, /portail/);
    assert.match(explicationDe('signal_autre_commande')!.arret, /commande/);
  });

  it('exclusions : écrites une à une, le reste est inconnu', () => {
    assert.ok(explicationDe('exclusion_spam') !== null);
    assert.ok(explicationDe('exclusion_reponse_automatique') !== null);
    assert.equal(explicationDe('exclusion_inventee'), null);
  });

  it('conversation reprise, rejouée en ombre : la cause du rejeu, jamais « rien ne manque » sans dire ce qu\'il aurait fait (POURQUOI-1216)', () => {
    assert.match(explicationDe('fil_humain_ombre_repond')!.arret, /réponse type écrite par Brow\.X/);
    assert.match(explicationDe('fil_humain_ombre_repond_appris')!.arret, /pas encore prouvé/);
    assert.match(explicationDe('fil_humain_ombre_non_rejoue')!.arret, /pas encore pu être rejouée/);
    assert.match(explicationDe('reponse_trouvee_non_ouverte')!.arret, /pas encore autorisée à partir seule/);
    assert.match(explicationDe('fil_humain_ombre_rien')!.arret, /n’aurait rien envoyé/);
  });

  it('motif inconnu : null, jamais deviné', () => {
    assert.equal(explicationDe('inconnu_xyz'), null);
    assert.equal(explicationDe('intention_inventee_sans_flux'), null);
    assert.equal(explicationDe('veto_inventee'), null);
    assert.equal(explicationDe('signal_inventee'), null);
    assert.equal(explicationDe(''), null);
    assert.equal(explicationDe('toString'), null);
    assert.equal(explicationDe('__proto__'), null);
  });
});
