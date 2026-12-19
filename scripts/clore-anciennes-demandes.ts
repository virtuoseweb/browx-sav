// Clore d'un coup les anciennes demandes (Brow.X, 2026-12-19 : « tous les dossiers jusqu'à présent bien archivés/clôturés »).
// `node --env-file=.env scripts/clore-anciennes-demandes.ts [--avant <date ISO>] [--essai | --appliquer --auteur <adresse>]`
// Par défaut : essai (compte et liste les identifiants par statut, n'écrit rien) ; --avant vaut maintenant si absent.
// --appliquer : le geste « C'est réglé » de l'application (store/traitement.ts reglerDemandes), par lots de 100 : exceptions marquées traitées,
// `clos_le` posé, une ligne `demande_reglee` (et `exception_traitee`) dans journal_reglages avec l'auteur et l'heure. Idempotent.
// Laissées ouvertes : réclamation ou ticket Futurlog en cours, envoi prévu ou planifié, envoi incertain (application/lib/clore-anciennes.ts).
// Notre base seule : aucune écriture Gmail, Shopify ni Futurlog. Sortie : des comptes et des numéros de demande, jamais un nom ni une adresse.
import { ouvrir } from '../store/db.ts';
import { exigerAuteur } from '../store/reglages.ts';

export interface Options { avant: Date; appliquer: boolean; auteur: string | undefined }

export function lireOptions(argv: string[], maintenant: Date = new Date()): Options | string {
  let avant = maintenant;
  let appliquer = false;
  let essai = false;
  let auteur: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--essai') essai = true;
    else if (a === '--appliquer') appliquer = true;
    else if (a === '--avant') {
      const v = argv[++i];
      const d = v === undefined ? new Date(NaN) : new Date(v);
      if (Number.isNaN(d.getTime())) return '--avant attend une date ISO (ex. 2026-12-19 ou 2026-12-19T08:00:00+01:00)';
      avant = d;
    } else if (a === '--auteur') auteur = argv[++i];
    else return `option inconnue : ${a}`;
  }
  if (essai && appliquer) return '--essai et --appliquer ne vont pas ensemble';
  if (avant.getTime() > maintenant.getTime()) return '--avant ne peut pas être dans le futur';
  if (appliquer) {
    if (auteur === undefined) return '--appliquer demande --auteur <votre adresse> (journal de qui a clos)';
    try { auteur = exigerAuteur(auteur); } catch { return '--auteur doit être une adresse e-mail'; }
  }
  return { avant, appliquer, auteur };
}

async function main(argv: string[]): Promise<number> {
  const o = lireOptions(argv);
  if (typeof o === 'string') { console.error(o); return 2; }
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL absente (lancer avec --env-file=.env)'); return 2; }
  const { cloreAnciennes } = await import('../application/lib/clore-anciennes.ts');
  const base = ouvrir(process.env.DATABASE_URL);
  try {
    const bilan = await cloreAnciennes(base.db, { avant: o.avant, appliquer: o.appliquer, auteur: o.auteur });
    console.log(JSON.stringify({ ...bilan, ids: bilan.ids.join(' '), ids_gardees: bilan.ids_gardees.join(' ') }, null, 2));
    if (!o.appliquer) console.log(`Essai : ${bilan.a_clore} demande(s) seraient closes, ${bilan.ids_gardees.length} laissée(s) ouverte(s). Rien n'est écrit.`);
    else console.log(`Appliqué : ${bilan.closes} demande(s) closes, ${bilan.ids_gardees.length} laissée(s) ouverte(s).`);
    return 0;
  } finally {
    await base.fermer();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error('échec', e instanceof Error ? e.message : ''); process.exitCode = 1; });
}
