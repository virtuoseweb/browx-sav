// Lot S, calculs purs de la section SAV de « Mes chiffres » (spec §H.3, §H.7) : jeux synthétiques (chiffres-sav-jeux.ts), valeurs attendues écrites en dur.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyserSav, classerTraitement, demandesParProduit } from './chiffres-sav.ts';
import type { EntreeSav, Plage, SortieSav } from './chiffres-sav.ts';
import type { DemandeSav, Traitement } from './chiffres-sav-lecture.ts';
import {
  COUVERTURE, MAINTENANT, PLAGE, PRODUITS_PAR_NUMERO, REFERENCE, demandeSav, demandesCourantes, demandesReference, demandesVingtSixMois, generateur,
} from './chiffres-sav-jeux.ts';

const proche = (reel: number | null, attendu: number, tolerance = 1e-9): void => {
  assert.notEqual(reel, null);
  assert.ok(Math.abs(reel! - attendu) <= tolerance, `${reel} loin de ${attendu}`);
};
const entree = (o: Partial<EntreeSav> = {}): EntreeSav => ({
  demandes: [...demandesCourantes(), ...demandesReference()], plage: PLAGE, reference: REFERENCE, couverture: COUVERTURE,
  commandes: { courante: 400, reference: 300 }, minutesParDemande: 4, maintenant: MAINTENANT, mode: 'coupe', ...o,
});
const sortie = (o: Partial<EntreeSav> = {}): SortieSav => analyserSav(entree(o));
// Un jeu de n demandes d'un même traitement, délais de première réponse donnés (minutes), un jour par demande du mois d'octobre.
const serie = (traitement: Traitement, delais: (number | null)[], source: 'service' | 'application' | 'gmail' = 'application', depart = 1000): DemandeSav[] =>
  delais.map((m, i) => demandeSav({ id: depart + i, jour: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}`, sujet: 'suivi_colis', traitement, premiere: m, source, derniere: m }));

describe('classement exclusif et total (§H.1)', () => {
  // S service parti, E équipe partie, P prise en main, O ombre « aurait traité », T réclamation du service. Code attendu écrit en dur, une ligne par combinaison.
  const TABLE: [number, number, number, number, number, Traitement][] = [
    [0, 0, 0, 0, 0, 'sans_reponse'], [0, 0, 0, 0, 1, 'ticket_seul'], [0, 0, 0, 1, 0, 'aurait_traite_seul'], [0, 0, 0, 1, 1, 'aurait_traite_seul'],
    [0, 0, 1, 0, 0, 'sans_reponse'], [0, 0, 1, 0, 1, 'ticket_seul'], [0, 0, 1, 1, 0, 'aurait_traite_seul'], [0, 0, 1, 1, 1, 'aurait_traite_seul'],
    [0, 1, 0, 0, 0, 'equipe'], [0, 1, 0, 0, 1, 'ticket_seul'], [0, 1, 0, 1, 0, 'aurait_traite_seul'], [0, 1, 0, 1, 1, 'aurait_traite_seul'],
    [0, 1, 1, 0, 0, 'equipe'], [0, 1, 1, 0, 1, 'ticket_seul'], [0, 1, 1, 1, 0, 'aurait_traite_seul'], [0, 1, 1, 1, 1, 'aurait_traite_seul'],
    [1, 0, 0, 0, 0, 'traite_seul'], [1, 0, 0, 0, 1, 'traite_seul'], [1, 0, 0, 1, 0, 'traite_seul'], [1, 0, 0, 1, 1, 'traite_seul'],
    [1, 0, 1, 0, 0, 'service_puis_equipe'], [1, 0, 1, 0, 1, 'service_puis_equipe'], [1, 0, 1, 1, 0, 'service_puis_equipe'], [1, 0, 1, 1, 1, 'service_puis_equipe'],
    [1, 1, 0, 0, 0, 'service_puis_equipe'], [1, 1, 0, 0, 1, 'service_puis_equipe'], [1, 1, 0, 1, 0, 'service_puis_equipe'], [1, 1, 0, 1, 1, 'service_puis_equipe'],
    [1, 1, 1, 0, 0, 'service_puis_equipe'], [1, 1, 1, 0, 1, 'service_puis_equipe'], [1, 1, 1, 1, 0, 'service_puis_equipe'], [1, 1, 1, 1, 1, 'service_puis_equipe'],
  ];
  it('la table de vérité couvre les 32 combinaisons, chacune une fois', () => {
    assert.equal(TABLE.length, 32);
    assert.equal(new Set(TABLE.map((l) => l.slice(0, 5).join(''))).size, 32);
  });
  for (const [s, e, p, o, t, code] of TABLE) {
    it(`S${s} E${e} P${p} O${o} T${t} donne ${code}`, () => {
      assert.equal(classerTraitement({ service: s === 1, equipe: e === 1, prise: p === 1, ombre: o === 1, ticket: t === 1 }), code);
    });
  }
  it('sans réponse du service, une prise en main n\'est pas un traitement du service (MS19, MS20)', () => {
    assert.equal(classerTraitement({ service: false, equipe: false, prise: true, ombre: false, ticket: false }), 'sans_reponse');
    assert.equal(classerTraitement({ service: true, equipe: false, prise: true, ombre: false, ticket: false }), 'service_puis_equipe');
  });
  it('en ombre, une demande aurait_traite_seul reste telle même avec une réponse de l\'équipe', () => {
    assert.equal(classerTraitement({ service: false, equipe: true, prise: false, ombre: true, ticket: false }), 'aurait_traite_seul');
  });
});

describe('comptes, parts et comparaison (jeu de 13 demandes contre 8)', () => {
  const s = sortie();
  it('état, mode et comptes de la plage', () => {
    assert.equal(s.etat, 'ok');
    assert.equal(s.etatReference, 'ok');
    assert.equal(s.modeEnvoi, 'coupe');
    assert.equal(s.courante.demandes, 13);
    assert.deepEqual(s.courante.parTraitement, { traite_seul: 4, service_puis_equipe: 1, aurait_traite_seul: 2, ticket_seul: 1, equipe: 4, sans_reponse: 1 });
    assert.equal(s.courante.ouvertesDepuisMoinsDe2Jours, 0);
    assert.equal(s.reference!.demandes, 8);
    assert.equal(s.reference!.parTraitement.equipe, 8);
  });
  it('écart et écart relatif sur le nombre de demandes', () => {
    assert.equal(s.ecart, 5);
    assert.equal(s.ecartRelatif, 0.625);
  });
  it('parts : traité seul et « aurait traité seul » restent deux chiffres, jamais additionnés (MS3)', () => {
    proche(s.partTraiteSeul, 4 / 13);
    proche(s.partAuraitTraiteSeul, 2 / 13);
    proche(s.partReponseService, 5 / 13);
    assert.ok(Math.abs(s.partTraiteSeul! + s.partAuraitTraiteSeul! - 6 / 13) < 1e-12, 'la somme existe en nombre mais aucune sortie ne la porte');
    assert.equal('partServiceOuOmbre' in s, false);
  });
  it('seules les demandes de la plage comptent : une demande d\'un autre jour est ignorée', () => {
    const autres = [demandeSav({ id: 900, jour: '2026-08-01', sujet: 'facture', traitement: 'equipe' }), demandeSav({ id: 901, jour: '2026-11-01', sujet: 'facture', traitement: 'equipe' })];
    const t = sortie({ demandes: [...entree().demandes, ...autres] });
    assert.equal(t.courante.demandes, 13);
    assert.equal(t.reference!.demandes, 8);
  });
  it('référence reçue telle quelle : deux plages de durées différentes ne sont pas retronquées par le lot S', () => {
    const t = sortie({ reference: { de: '2026-09-01', a: '2026-09-15' } });
    assert.equal(t.reference!.demandes, 5);
    assert.equal(t.ecart, 8);
  });
  it('sans référence : aucun écart, aucune référence', () => {
    const t = sortie({ reference: null, commandes: { courante: 400, reference: null } });
    assert.equal(t.reference, null);
    assert.equal(t.etatReference, null);
    assert.equal(t.ecart, null);
    assert.equal(t.ecartRelatif, null);
    assert.equal(t.premiereReponseReference, null);
    assert.equal(t.tauxParCommande.reference, null);
    assert.ok(t.motifs.every((m) => m.reference === null && m.ecart === null && m.ecartRelatif === null));
  });
  it('référence à zéro demande : écart relatif nul de sens, jamais infini', () => {
    const t = sortie({ demandes: demandesCourantes() });
    assert.equal(t.reference!.demandes, 0);
    assert.equal(t.ecart, 13);
    assert.equal(t.ecartRelatif, null);
  });
  it('les demandes ouvertes depuis moins de deux jours sont comptées à part', () => {
    const recentes = [
      demandeSav({ id: 910, jour: '2026-11-14', heure: '08:00:00', sujet: 'facture', traitement: 'sans_reponse' }),   // 26 h avant MAINTENANT
      demandeSav({ id: 911, jour: '2026-11-12', heure: '08:00:00', sujet: 'facture', traitement: 'sans_reponse' }),   // 74 h avant
      demandeSav({ id: 912, jour: '2026-11-12', heure: '22:00:00', sujet: 'facture', traitement: 'sans_reponse' }),   // 60 h avant : au-delà de deux jours
    ];
    const t = sortie({ plage: { de: '2026-11-01', a: '2026-11-15' }, reference: null, demandes: recentes });
    assert.equal(t.courante.demandes, 3);
    assert.equal(t.courante.ouvertesDepuisMoinsDe2Jours, 1);
  });
  it('l\'entrée n\'est pas modifiée', () => {
    const e = entree();
    const avant = JSON.stringify(e.demandes);
    analyserSav(e);
    assert.equal(JSON.stringify(e.demandes), avant);
  });
});

describe('états, plages hors historique et notes', () => {
  it('une plage avant l\'ouverture est absente : aucun zéro à la place (MS18)', () => {
    const s = sortie({ plage: { de: '2024-03-01', a: '2024-03-31' }, reference: { de: '2024-02-01', a: '2024-02-29' } });
    assert.equal(s.etat, 'absent');
    assert.equal(s.etatReference, 'absent');
    assert.equal(s.ecart, null);
    assert.equal(s.ecartRelatif, null);
    assert.equal(s.partTraiteSeul, null);
    assert.equal(s.partAuraitTraiteSeul, null);
    assert.equal(s.partReponseService, null);
    assert.equal(s.tauxParCommande.courante, null);
    assert.equal(s.temps.parMois, null);
    assert.equal(s.temps.parAn, null);
    assert.equal(s.premiereReponse.n, 0);
    assert.equal(s.premiereReponse.medianeMinutes, null);
    assert.ok(s.notes.includes('reference_absente'));
    assert.ok(s.notes.includes('historique_court'));
  });
  it('référence absente : ni comptes, ni motifs, ni taux de référence, jamais un zéro à la place (§H.3, MS18)', () => {
    // couverture qui commence le 1er octobre, référence en septembre : la référence est absente, la plage courante est lue
    const s = sortie({ couverture: { ...COUVERTURE, premierJour: '2026-10-01' } });
    assert.equal(s.etatReference, 'absent');
    assert.equal(s.reference, null);
    assert.equal(s.ecart, null);
    assert.equal(s.tauxParCommande.reference, null);
    assert.ok(s.motifs.length > 0);
    assert.ok(s.motifs.every((m) => m.reference === null && m.ecart === null && m.ecartRelatif === null), 'aucun motif ne compare à une référence absente');
    assert.deepEqual(s.motifs.map((m) => m.sujet).sort(), ['facture', 'produit_defectueux', 'suivi_colis', null].sort(), 'les motifs de la référence ne s\'ajoutent pas');
  });
  it('référence incomplète (commence avant l\'ouverture) : écarts par motif et taux de référence nuls comme l\'écart global', () => {
    const s = sortie({ couverture: { ...COUVERTURE, premierJour: '2026-09-10' } });
    assert.equal(s.etatReference, 'incomplet');
    assert.equal(s.ecart, null);
    assert.equal(s.tauxParCommande.reference, null);
    assert.ok(s.motifs.every((m) => m.reference === null && m.ecart === null && m.ecartRelatif === null));
    assert.ok(s.motifs.some((m) => m.demandes > 0), 'la plage courante reste lue');
  });
  it('plage courante qui commence avant l\'ouverture : taux par commande nul, un jour sans historique n\'est pas compté zéro', () => {
    const s = sortie({ couverture: { ...COUVERTURE, premierJour: '2026-10-10' } });
    assert.equal(s.etat, 'incomplet');
    assert.equal(s.tauxParCommande.courante, null);
    assert.equal(s.tauxParCommande.reference, null, 'la référence tombe aussi avant l\'ouverture');
  });
  it('plage complète : le taux par commande reste calculé', () => {
    assert.notEqual(sortie().tauxParCommande.courante, null);
  });
  it('plage courante absente : les zéros des comptes ne se lisent qu\'avec `etat` (contrat de la vague 2, suivi nommé S-ZEROS-ABSENT)', () => {
    const s = sortie({ plage: { de: '2024-03-01', a: '2024-03-31' }, reference: null });
    assert.equal(s.etat, 'absent');
    assert.equal(s.courante.demandes, 0);
    assert.equal(s.temps.heures, 0);
    assert.equal(s.premiereReponseReference, null);
  });
  it('sans aucune demande en couverture, la plage est absente', () => {
    const s = sortie({ couverture: { premierJour: null, dernierJour: null, demandes: 0 }, demandes: [] });
    assert.equal(s.etat, 'absent');
    assert.equal(s.ecart, null);
  });
  it('une plage qui commence avant l\'ouverture est incomplète, sans écart, avec la note de l\'historique court', () => {
    const s = sortie({ couverture: { ...COUVERTURE, premierJour: '2026-10-10' } });
    assert.equal(s.etat, 'incomplet');
    assert.equal(s.ecart, null);
    assert.equal(s.temps.parMois, null);
    assert.ok(s.notes.includes('historique_court'));
  });
  it('une référence qui tombe en partie avant l\'ouverture : référence incomplète, écart null, note reference_absente', () => {
    const s = sortie({ couverture: { ...COUVERTURE, premierJour: '2026-09-10' } });
    assert.equal(s.etat, 'ok');
    assert.equal(s.etatReference, 'incomplet');
    assert.equal(s.ecart, null);
    assert.ok(s.notes.includes('reference_absente'));
  });
  it('une plage qui contient aujourd\'hui est incomplète, note periode_en_cours, écart gardé (règle à jours égaux de V), projection nulle', () => {
    const s = sortie({ plage: { de: '2026-11-01', a: '2026-11-15' }, reference: { de: '2026-10-01', a: '2026-10-15' } });
    assert.equal(s.etat, 'incomplet');
    assert.ok(s.notes.includes('periode_en_cours'));
    assert.equal(typeof s.ecart, 'number');
    assert.equal(s.temps.parMois, null);
    assert.equal(s.temps.potentielParAn, null);
  });
  it('une plage entièrement dans le futur est absente, sans écart même face à une référence lue', () => {
    assert.equal(sortie({ plage: { de: '2026-12-01', a: '2026-12-31' }, reference: null }).etat, 'absent');
    const s = sortie({ plage: { de: '2026-12-01', a: '2026-12-30' }, reference: REFERENCE });
    assert.equal(s.etat, 'absent');
    assert.equal(s.ecart, null);
    assert.equal(s.ecartRelatif, null);
    assert.ok(!s.notes.includes('historique_court'));
  });
  it('notes : envoi coupé, Gmail seul, rattachement partiel, délais mesurés depuis la lecture, temps non travaillé, dans l\'ordre du type', () => {
    const s = sortie({ produitsParNumero: PRODUITS_PAR_NUMERO });
    assert.deepEqual(s.notes, ['delai_depuis_lecture', 'envoi_coupe_aucun_traite_seul', 'gmail_derniere_reponse_seulement', 'rattachement_partiel', 'temps_mesure_pas_travail']);
  });
  it('envoi ouvert : pas de note d\'envoi coupé ; mode inconnu : idem', () => {
    assert.ok(!sortie({ mode: 'ouvert' }).notes.includes('envoi_coupe_aucun_traite_seul'));
    const s = sortie({ mode: 'inconnu' });
    assert.equal(s.modeEnvoi, 'inconnu');
    assert.ok(!s.notes.includes('envoi_coupe_aucun_traite_seul'));
  });
  it('sans réponse Gmail seule, pas de note Gmail ; sans produitsParNumero, rattachement null et note de rattachement partiel', () => {
    const sans13 = entree().demandes.filter((d) => d.id !== 13);
    const s = sortie({ demandes: sans13 });
    assert.ok(!s.notes.includes('gmail_derniere_reponse_seulement'));
    assert.equal(s.rattachement, null);
    assert.ok(s.notes.includes('rattachement_partiel'));
  });
});

describe('délais (§H.3)', () => {
  const s = sortie();
  it('première réponse : médiane, moyenne, quartiles et 90e centile au rang le plus proche, Gmail seul exclu', () => {
    // 3 4 5 6 8 30 60 120 240 400 : n = 10 (la réponse Gmail de la demande 13 n'entre pas)
    assert.equal(s.premiereReponse.n, 10);
    assert.equal(s.premiereReponse.medianeMinutes, 19);
    proche(s.premiereReponse.moyenneMinutes, 87.6);
    assert.equal(s.premiereReponse.q1Minutes, 5);
    assert.equal(s.premiereReponse.q3Minutes, 120);
    assert.equal(s.premiereReponse.p90Minutes, 240);
    assert.equal(s.premiereReponse.etale, true);
    assert.equal(s.premiereReponse.ecartes, 0);
  });
  it('durée de traitement : dernière réponse moins ouverture, la réponse Gmail seule y entre', () => {
    // 4 5 6 8 45 60 120 300 400 600 900 : n = 11
    assert.equal(s.traitement.n, 11);
    assert.equal(s.traitement.medianeMinutes, 60);
    proche(s.traitement.moyenneMinutes, 2448 / 11);
    assert.equal(s.traitement.q1Minutes, 6);
    assert.equal(s.traitement.q3Minutes, 400);
    assert.equal(s.traitement.p90Minutes, 600);
  });
  it('la valeur principale est la médiane, pas la moyenne (MS6)', () => {
    assert.notEqual(s.premiereReponse.medianeMinutes, s.premiereReponse.moyenneMinutes);
    assert.equal(s.premiereReponse.medianeMinutes, 19);
  });
  it('douze délais 1 à 12 : médiane 6,5, quartiles 3 et 9, p90 11, non étalé', () => {
    const t = sortie({ demandes: serie('equipe', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), reference: null });
    const d = t.premiereReponse;
    assert.deepEqual([d.n, d.medianeMinutes, d.moyenneMinutes, d.q1Minutes, d.q3Minutes, d.p90Minutes, d.etale], [12, 6.5, 6.5, 3, 9, 11, false]);
  });
  it('étalé quand la moyenne atteint 1,5 fois la médiane, et pas en dessous', () => {
    const base = [10, 10, 10, 10, 10, 10, 10, 10, 10];
    assert.equal(sortie({ demandes: serie('equipe', [...base, 50]), reference: null }).premiereReponse.etale, false);   // moyenne 14 < 15
    assert.equal(sortie({ demandes: serie('equipe', [...base, 60]), reference: null }).premiereReponse.etale, true);    // moyenne 15 = 1,5 x 10
  });
  it('moins de dix délais : seul n est donné', () => {
    const t = sortie({ demandes: serie('equipe', [1, 2, 3, 4, 5, 6, 7, 8, 9]), reference: null });
    assert.deepEqual(t.premiereReponse, { n: 9, medianeMinutes: null, moyenneMinutes: null, q1Minutes: null, q3Minutes: null, p90Minutes: null, etale: false, ecartes: 0 });
  });
  it('un délai négatif ou de plus de 90 jours est écarté et compté, il n\'entre pas dans la médiane (MS7)', () => {
    const t = sortie({ demandes: serie('equipe', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -5, 90 * 1440 + 1]), reference: null });
    const d = t.premiereReponse;
    assert.deepEqual([d.n, d.ecartes, d.medianeMinutes, d.q1Minutes], [10, 2, 5.5, 3]);
  });
  it('exactement 90 jours est gardé', () => {
    const t = sortie({ demandes: serie('equipe', [1, 2, 3, 4, 5, 6, 7, 8, 9, 90 * 1440]), reference: null });
    assert.equal(t.premiereReponse.n, 10);
    assert.equal(t.premiereReponse.ecartes, 0);
  });
  it('les demandes sans réponse n\'entrent dans aucun délai ni dans les écartés', () => {
    const t = sortie({ demandes: serie('sans_reponse', [null, null, null]), reference: null });
    assert.equal(t.premiereReponse.n, 0);
    assert.equal(t.premiereReponse.ecartes, 0);
    assert.equal(t.traitement.n, 0);
  });
  it('par traitement : le service répond plus vite, chaque série garde sa règle des dix', () => {
    const demandes = [...serie('traite_seul', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 'service', 2000), ...serie('equipe', [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000], 'application', 3000), ...serie('service_puis_equipe', [5, 6], 'service', 4000)];
    const t = sortie({ demandes, reference: null });
    const par = Object.fromEntries(t.parTraitementDelai.map((x) => [x.traitement, x.premiereReponse]));
    assert.deepEqual(t.parTraitementDelai.map((x) => x.traitement), ['traite_seul', 'service_puis_equipe', 'equipe']);
    assert.equal(par.traite_seul!.medianeMinutes, 6.5);
    assert.equal(par.equipe!.medianeMinutes, 550);
    assert.equal(par.service_puis_equipe!.n, 2);
    assert.equal(par.service_puis_equipe!.medianeMinutes, null);
  });
  it('délais de la référence : mêmes règles', () => {
    assert.equal(s.premiereReponseReference!.n, 8);
    assert.equal(s.premiereReponseReference!.medianeMinutes, null);
    const t = sortie({ demandes: [...serie('equipe', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map((d) => ({ ...d, jour: '2026-09-10', ouvertLe: new Date('2026-09-10T09:00:00Z'), premiereReponseLe: new Date(new Date('2026-09-10T09:00:00Z').getTime() + (d.id - 999) * 60_000) }))] });
    assert.equal(t.premiereReponseReference!.n, 10);
    assert.equal(t.premiereReponseReference!.medianeMinutes, 5.5);
  });
});

describe('temps économisé (§H.3)', () => {
  const s = sortie();
  it('heures = traitées seules x minutes ÷ 60 ; potentielles à part ; service_puis_equipe ne compte pas (MS10)', () => {
    proche(s.temps.heures, 16 / 60);
    proche(s.temps.heuresPotentielles, 8 / 60);
    assert.equal(s.temps.minutesParDemande, 4);
  });
  it('projection : 30,4375 jours par mois, 365 par an, sur les 31 jours de la plage (MS8)', () => {
    proche(s.temps.parMois, (16 / 60 / 31) * 30.4375);
    proche(s.temps.parAn, (16 / 60 / 31) * 365);
    proche(s.temps.potentielParMois, (8 / 60 / 31) * 30.4375);
    proche(s.temps.potentielParAn, (8 / 60 / 31) * 365);
  });
  it('sous 14 jours, aucune projection ; à 14 jours, une projection (MS9)', () => {
    const treize = sortie({ plage: { de: '2026-10-01', a: '2026-10-13' }, reference: null });
    assert.equal(treize.temps.parMois, null);
    assert.equal(treize.temps.parAn, null);
    assert.equal(treize.temps.potentielParMois, null);
    const quatorze = sortie({ plage: { de: '2026-10-01', a: '2026-10-14' }, reference: null });
    assert.equal(typeof quatorze.temps.parMois, 'number');
  });
  it('sensibilité : la moitié, la base, une fois et demie, arrondies, au moins 1', () => {
    assert.deepEqual(s.temps.sensibilite.map((x) => x.minutes), [2, 4, 6]);
    proche(s.temps.sensibilite[0]!.heures, 8 / 60);
    proche(s.temps.sensibilite[2]!.heuresPotentielles, 12 / 60);
    assert.deepEqual(sortie({ minutesParDemande: 5 }).temps.sensibilite.map((x) => x.minutes), [3, 5, 8]);
    assert.deepEqual(sortie({ minutesParDemande: 1 }).temps.sensibilite.map((x) => x.minutes), [1, 1, 2]);
    assert.deepEqual(sortie({ minutesParDemande: 0.4 }).temps.sensibilite.map((x) => x.minutes), [1, 1, 1]);   // plancher à 1 même hors contrat
  });
  it('envoi coupé, rien n\'est traité seul : zéro heure économisée, heures potentielles à part', () => {
    const t = sortie({ demandes: entree().demandes.filter((d) => d.traitement !== 'traite_seul') });
    assert.equal(t.temps.heures, 0);
    proche(t.temps.heuresPotentielles, 8 / 60);
  });
});

describe('taux par commande et par motif', () => {
  const s = sortie();
  it('demandes ÷ commandes de la même plage, jamais l\'inverse (MS11)', () => {
    proche(s.tauxParCommande.courante, 13 / 400);
    proche(s.tauxParCommande.reference, 8 / 300);
  });
  it('sans commande ou à zéro commande : null', () => {
    assert.deepEqual(sortie({ commandes: { courante: null, reference: 0 } }).tauxParCommande, { courante: null, reference: null });
  });
  it('par motif : comptes, parts, référence, écarts, traité seul et « aurait traité seul » par sujet, tri décroissant puis clé', () => {
    assert.deepEqual(s.motifs.map((m) => [m.sujet, m.demandes, m.reference, m.ecart, m.traiteSeul, m.auraitTraiteSeul]), [
      ['suivi_colis', 5, 4, 1, 3, 1],
      ['facture', 3, 2, 1, 1, 1],
      ['produit_defectueux', 3, 0, 3, 0, 0],
      [null, 2, 1, 1, 0, 0],
      ['suivi_retour', 0, 1, -1, 0, 0],
    ]);
    proche(s.motifs[0]!.part, 5 / 13);
    assert.equal(s.motifs[0]!.ecartRelatif, 0.25);
    assert.equal(s.motifs[2]!.ecartRelatif, null);
    assert.equal(s.motifs[4]!.part, 0);
    assert.equal(s.motifs[4]!.ecartRelatif, -1);
    proche(s.motifs.reduce((n, m) => n + m.part, 0), 1);
  });
});

describe('rattachement par produit (§H.3, §H.4)', () => {
  it('une demande est comptée une fois par produit distinct de sa commande (MS12), les autres sont sans rattachement', () => {
    const r = sortie({ produitsParNumero: PRODUITS_PAR_NUMERO }).rattachement!;
    assert.equal(r.rattachees, 7);
    assert.equal(r.sansRattachement, 6);
    assert.deepEqual([...r.demandesParProduit.entries()].sort(), [['p:1', 4], ['p:2', 3], ['p:3', 1]]);
  });
  it('demandesParProduit : numéro normalisé (espaces, forme #chiffres), sinon sans rattachement', () => {
    const produits = new Map([['#10001', [{ cle: 'p:1', quantite: 1 }]], ['#12345', [{ cle: 'p:9', quantite: 1 }]]]);
    const r = demandesParProduit([
      { id: 1, commande: '#10001' }, { id: 2, commande: ' #10001 ' }, { id: 3, commande: '10001' }, { id: 4, commande: '#12' },
      { id: 5, commande: '#1234567890' }, { id: 6, commande: null }, { id: 7, commande: '' }, { id: 8, commande: '#12345' }, { id: 9, commande: '#99999' },
    ], produits);
    assert.equal(r.rattachees, 3);
    assert.equal(r.sansRattachement, 6);
    assert.deepEqual([...r.parProduit.entries()].sort(), [['p:1', 2], ['p:9', 1]]);
  });
  it('un numéro dont la liste de produits est vide n\'est pas rattaché', () => {
    const r = demandesParProduit([{ id: 1, commande: '#10001' }], new Map([['#10001', []]]));
    assert.deepEqual([r.rattachees, r.sansRattachement, r.parProduit.size], [0, 1, 0]);
  });
  it('aucun numéro de commande ne sort dans la sortie (MS13)', () => {
    const s = sortie({ produitsParNumero: PRODUITS_PAR_NUMERO });
    const texte = JSON.stringify(s, (_c, v) => (v instanceof Map ? [...v.entries()] : v));
    assert.equal(/#\d{3,}/.test(texte), false);
    assert.equal(/1000\d|99999/.test(texte), false);
    assert.equal('commande' in s, false);
  });
});

describe('formes (miroirs du contrat §H.2 et §H.3)', () => {
  it('Plage', () => {
    const p: Plage = { de: '2026-10-01', a: '2026-10-31' };
    assert.deepEqual(Object.keys(p), ['de', 'a']);
  });
  it('DemandeSav (fixture)', () => {
    assert.deepEqual(Object.keys(demandesCourantes()[0]!).sort(), ['commande', 'derniereReponseLe', 'id', 'jour', 'ouvertLe', 'premiereReponseLe', 'premiereReponseSource', 'sujet', 'traitement']);
  });
  it('SortieSav', () => {
    assert.deepEqual(Object.keys(sortie()).sort(), [
      'courante', 'ecart', 'ecartRelatif', 'etat', 'etatReference', 'modeEnvoi', 'motifs', 'notes', 'ombreMesuree', 'ombreMesureeReference', 'partAuraitTraiteSeul', 'partReponseService', 'partTraiteSeul',
      'parTraitementDelai', 'premiereReponse', 'premiereReponseReference', 'rattachement', 'reference', 'tauxParCommande', 'temps', 'traitement',
    ].sort());
    assert.deepEqual(Object.keys(sortie().temps).sort(), ['heures', 'heuresPotentielles', 'minutesParDemande', 'parAn', 'parMois', 'potentielParAn', 'potentielParMois', 'sensibilite']);
    assert.deepEqual(Object.keys(sortie().premiereReponse).sort(), ['ecartes', 'etale', 'medianeMinutes', 'moyenneMinutes', 'n', 'p90Minutes', 'q1Minutes', 'q3Minutes']);
  });
});

describe('générateur de jeux', () => {
  it('même graine, même suite', () => {
    const a = generateur(42); const b = generateur(42);
    assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
    assert.ok(generateur(42)() < 1);
  });
  it('jeu de 26 mois : déterministe, et chaque mois civil se lit à part sans perdre ni doubler une demande', () => {
    const jeu = demandesVingtSixMois();
    assert.deepEqual(demandesVingtSixMois().map((d) => d.id), jeu.map((d) => d.id));
    assert.notDeepEqual(demandesVingtSixMois(1).map((d) => d.id), jeu.map((d) => d.id), 'une autre graine donne un autre jeu');
    assert.ok(jeu.length > 600 && jeu.length < 1500, `${jeu.length} demandes`);
    const maintenant = new Date('2026-11-15T10:00:00Z');
    const couverture = { premierJour: '2024-10-01', dernierJour: '2026-11-14', demandes: jeu.length };
    let somme = 0;
    let projetes = 0;
    for (let k = 0; k < 25; k += 1) {
      const debut = new Date(Date.UTC(2024, 9 + k, 1));
      const fin = new Date(Date.UTC(2024, 10 + k, 0));
      const plage = { de: debut.toISOString().slice(0, 10), a: fin.toISOString().slice(0, 10) };
      const s = analyserSav({ demandes: jeu, plage, reference: null, couverture, commandes: { courante: 500, reference: null }, minutesParDemande: 4, maintenant, mode: 'ouvert' });
      assert.equal(s.etat, 'ok', plage.de);
      assert.equal(Object.values(s.courante.parTraitement).reduce((n, x) => n + x, 0), s.courante.demandes, plage.de);
      somme += s.courante.demandes;
      if (s.temps.parAn !== null) projetes += 1;
    }
    assert.equal(somme, jeu.filter((d) => d.jour < '2026-11-01').length);
    assert.equal(projetes, 25, 'chaque mois complet dépasse 14 jours : projection donnée');
  });
});

describe('« aurait traité seul » sans ombre pour toute la période : non mesuré, jamais 0', () => {
  it('une demande non traitée par le service sans ligne d\'ombre : part et heures potentielles nulles, projection nulle', () => {
    const base = sortie();
    assert.notEqual(base.partAuraitTraiteSeul, null);
    const premiere = entree().demandes.findIndex((d) => d.traitement !== 'traite_seul' && d.traitement !== 'service_puis_equipe' && d.jour >= PLAGE.de && d.jour <= PLAGE.a);
    const jeu = entree().demandes.map((d, i) => (i === premiere ? { ...d, ombreLue: false } : d));
    const s = analyserSav(entree({ demandes: jeu }));
    assert.equal(s.partAuraitTraiteSeul, null);
    assert.equal(s.ombreMesuree, false);
    assert.equal(base.ombreMesuree, true);
    assert.equal(s.temps.heuresPotentielles, null);
    assert.equal(s.temps.potentielParMois, null);
    assert.ok(s.temps.sensibilite.every((x) => x.heuresPotentielles === null));
    assert.equal(s.partTraiteSeul, base.partTraiteSeul);
  });
  it('une demande traitée par le service sans ligne d\'ombre ne compte pas : la mesure reste', () => {
    const i = entree().demandes.findIndex((d) => d.traitement === 'traite_seul' && d.jour >= PLAGE.de && d.jour <= PLAGE.a);
    assert.ok(i >= 0);
    const jeu = entree().demandes.map((d, k) => (k === i ? { ...d, ombreLue: false } : d));
    assert.equal(analyserSav(entree({ demandes: jeu })).partAuraitTraiteSeul, sortie().partAuraitTraiteSeul);
  });
});
