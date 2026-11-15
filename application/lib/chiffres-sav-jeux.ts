// Jeux d'essai synthétiques et déterministes du lot S (§3.5, §H.7) : aucune donnée de cliente (numéros de commande fictifs, jours inventés),
// typés sur les types miroirs de la lecture. Les valeurs attendues sont écrites en dur dans chiffres-sav.spec.ts, jamais recalculées d'ici.
import type { CouvertureSav, DemandeSav, Traitement } from './chiffres-sav-lecture.ts';

export const MAINTENANT = new Date('2026-11-15T10:00:00Z');
export const PLAGE = { de: '2026-10-01', a: '2026-10-31' };       // 31 jours, terminée
export const REFERENCE = { de: '2026-09-01', a: '2026-09-30' };   // 30 jours
export const COUVERTURE: CouvertureSav = { premierJour: '2025-01-01', dernierJour: '2026-11-14', demandes: 5000 };

// Suite linéaire congruentielle à graine fixe (Numerical Recipes) : même suite à chaque exécution.
export function generateur(graine: number): () => number {
  let x = graine >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

interface Option {
  id: number; jour: string; sujet: string | null; traitement: Traitement; commande?: string | null;
  premiere?: number | null; source?: 'service' | 'application' | 'gmail'; derniere?: number | null; heure?: string;
}

// `premiere` et `derniere` : minutes écoulées depuis l'ouverture (jour à 09:00 UTC, 10 h ou 11 h à Paris).
export function demandeSav(o: Option): DemandeSav {
  const ouvertLe = new Date(`${o.jour}T${o.heure ?? '09:00:00'}Z`);
  const plus = (m: number | null | undefined): Date | null => (m === null || m === undefined ? null : new Date(ouvertLe.getTime() + m * 60_000));
  return {
    id: o.id, jour: o.jour, ouvertLe, sujet: o.sujet, traitement: o.traitement,
    premiereReponseLe: plus(o.premiere), premiereReponseSource: o.premiere === null || o.premiere === undefined ? null : (o.source ?? 'application'),
    derniereReponseLe: plus(o.derniere), commande: o.commande ?? null,
  };
}

// 13 demandes d'octobre 2026, une par cas de §H.1 plus les cas limites (réponse Gmail seule, sans numéro, hors historique).
export function demandesCourantes(): DemandeSav[] {
  return [
    demandeSav({ id: 1, jour: '2026-10-02', sujet: 'suivi_colis', traitement: 'traite_seul', commande: '#10001', premiere: 5, source: 'service', derniere: 5 }),
    demandeSav({ id: 2, jour: '2026-10-03', sujet: 'suivi_colis', traitement: 'traite_seul', commande: '#10002', premiere: 8, source: 'service', derniere: 8 }),
    demandeSav({ id: 3, jour: '2026-10-04', sujet: 'facture', traitement: 'service_puis_equipe', commande: '#10003', premiere: 3, source: 'service', derniere: 600 }),
    demandeSav({ id: 4, jour: '2026-10-05', sujet: 'facture', traitement: 'aurait_traite_seul', commande: '#10004', premiere: 120, derniere: 120 }),
    demandeSav({ id: 5, jour: '2026-10-06', sujet: 'suivi_colis', traitement: 'aurait_traite_seul', commande: '#10005', premiere: 30, derniere: 45 }),
    demandeSav({ id: 6, jour: '2026-10-07', sujet: null, traitement: 'ticket_seul', commande: '#10006' }),
    demandeSav({ id: 7, jour: '2026-10-08', sujet: 'produit_defectueux', traitement: 'equipe', commande: '#10007', premiere: 240, derniere: 300 }),
    demandeSav({ id: 8, jour: '2026-10-09', sujet: 'produit_defectueux', traitement: 'equipe', commande: null, premiere: 60, derniere: 60 }),
    demandeSav({ id: 9, jour: '2026-10-10', sujet: 'suivi_colis', traitement: 'sans_reponse', commande: '#10008' }),
    demandeSav({ id: 10, jour: '2026-10-11', sujet: 'facture', traitement: 'traite_seul', commande: '#10009', premiere: 6, source: 'service', derniere: 6 }),
    demandeSav({ id: 11, jour: '2026-10-12', sujet: null, traitement: 'equipe', commande: null, premiere: 400, derniere: 400 }),
    demandeSav({ id: 12, jour: '2026-10-13', sujet: 'suivi_colis', traitement: 'traite_seul', commande: '#99999', premiere: 4, source: 'service', derniere: 4 }),
    demandeSav({ id: 13, jour: '2026-10-14', sujet: 'produit_defectueux', traitement: 'equipe', commande: '#10013', premiere: 900, source: 'gmail', derniere: 900 }),
  ];
}

// 8 demandes de septembre 2026 (la période d'avant) : 4 suivi de colis, 2 factures, 1 retour, 1 sans sujet.
export function demandesReference(): DemandeSav[] {
  const l: [string, string | null][] = [
    ['2026-09-02', 'suivi_colis'], ['2026-09-05', 'suivi_colis'], ['2026-09-09', 'suivi_colis'], ['2026-09-12', 'suivi_colis'],
    ['2026-09-15', 'facture'], ['2026-09-20', 'facture'], ['2026-09-24', 'suivi_retour'], ['2026-09-28', null],
  ];
  return l.map(([jour, sujet], i) => demandeSav({ id: 100 + i, jour, sujet, traitement: 'equipe', premiere: 60 + 10 * i, derniere: 90 + 10 * i }));
}

export const PRODUITS_PAR_NUMERO: ReadonlyMap<string, { cle: string; quantite: number }[]> = new Map([
  ['#10001', [{ cle: 'p:1', quantite: 1 }, { cle: 'p:2', quantite: 1 }]],
  ['#10002', [{ cle: 'p:1', quantite: 1 }]],
  ['#10003', [{ cle: 'p:1', quantite: 1 }, { cle: 'p:1', quantite: 2 }]],   // deux lignes du même produit : une demande, un produit
  ['#10004', [{ cle: 'p:2', quantite: 1 }]],
  ['#10005', [{ cle: 'p:2', quantite: 3 }]],
  ['#10007', [{ cle: 'p:3', quantite: 1 }]],
  ['#10009', [{ cle: 'p:1', quantite: 1 }]],
]);

// 26 mois de demandes (2024-10-01 au 2026-11-14), graine fixe : de 0 à 3 demandes par jour, traitement et sujet tirés de la suite. Même jeu à chaque exécution (§3.5).
export const DEBUT_VINGT_SIX_MOIS = '2024-10-01';
export function demandesVingtSixMois(graine = 20261115): DemandeSav[] {
  const hasard = generateur(graine);
  const traitements: Traitement[] = ['traite_seul', 'service_puis_equipe', 'aurait_traite_seul', 'ticket_seul', 'equipe', 'sans_reponse'];
  const sujets: (string | null)[] = ['suivi_colis', 'facture', 'produit_defectueux', 'suivi_retour', null];
  const sortie: DemandeSav[] = [];
  const fin = Date.UTC(2026, 10, 14);
  let id = 50_000;
  for (let t = Date.UTC(2024, 9, 1); t <= fin; t += 86_400_000) {
    const jour = new Date(t).toISOString().slice(0, 10);
    const n = Math.floor(hasard() * 4);
    for (let i = 0; i < n; i += 1) {
      const traitement = traitements[Math.floor(hasard() * traitements.length)]!;
      const repond = traitement !== 'sans_reponse' && traitement !== 'ticket_seul' && traitement !== 'aurait_traite_seul';
      id += 1;
      sortie.push(demandeSav({
        id, jour, sujet: sujets[Math.floor(hasard() * sujets.length)]!, traitement, heure: `${String(8 + i).padStart(2, '0')}:00:00`,
        premiere: repond ? 5 + Math.floor(hasard() * 600) : null, source: traitement === 'traite_seul' ? 'service' : 'application', derniere: repond ? 700 : null,
      }));
    }
  }
  return sortie;
}
