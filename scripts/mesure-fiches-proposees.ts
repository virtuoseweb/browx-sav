// RENVOI-PROPOSE-1219 : fiches de geste SIMULÉES (gestes.simule) comparées, PAR CONVERSATION (la cliente signale au rang 1, l'équipe renvoie souvent plus
// tard, après la réponse de Futurlog : une fiche vaut accord si l'équipe a fait ce geste à n'importe quel rang du fil), aux gestes de l'équipe lus par le juge
// (concordances.gestes_equipe). Lecture seule, codes seulement (aucun texte, aucune donnée de cliente). À lancer sur la base où l'ombre a écrit ses
// fiches (branche Neon jetable du rejeu). Aucun seuil : des comptes bruts (accord, autre geste, aucun geste, non jugée, manquées).
// Usage : node scripts/mesure-fiches-proposees.ts [--jours 8]   (DATABASE_URL lue dans l'environnement)
import postgres from 'postgres';

const GESTE_EQUIPE: Record<string, string> = { renvoi: 'renvoi', adresse: 'modification_adresse', annulation: 'annulation', retour: 'retour', tva: 'facture' };
const i = process.argv.indexOf('--jours');
const jours = i >= 0 ? Number(process.argv[i + 1]) : 8;
const c = postgres(process.env.DATABASE_URL!, { max: 1 });
await c`set default_transaction_read_only = on`;
const equipe = await c<{ fil_id: string; rang: number; gestes: string[] | null; motif: string | null; intention: string | null }[]>`
  select distinct on (s.fil_id, s.rang) s.fil_id, s.rang, co.gestes_equipe as gestes, s.motif, s.intention_a as intention
  from concordances co join simulations s on s.id = co.simulation_id
  where co.reponse_equipe_le > now() - make_interval(days => ${jours})
  order by s.fil_id, s.rang, co.juge_le desc`;
const cle = (f: string, r: number): string => `${f}:${r}`;
const parMessage = new Map(equipe.map((e) => [cle(e.fil_id, e.rang), e]));
const fiches = await c<{ id: number; type: string; detail: string | null; fil_id: string; rang: number | null; lignes: unknown }[]>`
  select distinct on (g.id) g.id, g.type, g.detail, g.fil_id, s.rang, g.lignes
  from gestes g left join simulations s on s.fil_id = g.fil_id and s.message_gmail = g.message_gmail
  where g.simule and g.cree_le > now() - interval '2 days'
  order by g.id, s.calcule_le desc`;
type Compte = { fiches: number; accord: number; autre_geste: number; aucun_geste: number; non_jugee: number };
const parFil = new Map<string, Set<string>>();
for (const e of equipe) {
  const g = parFil.get(e.fil_id) ?? new Set<string>();
  for (const x of e.gestes ?? []) g.add(x);
  parFil.set(e.fil_id, g);
}
const comptes = new Map<string, Compte>();
const filsAvecFiche = new Map<string, Set<string>>();
for (const f of fiches) {
  const k = `${f.type}/${f.detail ?? 'chaine'}`;
  const n = comptes.get(k) ?? { fiches: 0, accord: 0, autre_geste: 0, aucun_geste: 0, non_jugee: 0 };
  n.fiches += 1;
  const g = parFil.get(f.fil_id);
  if (g === undefined) n.non_jugee += 1;
  else if (g.has(GESTE_EQUIPE[f.type] ?? f.type)) n.accord += 1;
  else if (g.size > 0) n.autre_geste += 1;
  else n.aucun_geste += 1;
  comptes.set(k, n);
  filsAvecFiche.set(f.type, (filsAvecFiche.get(f.type) ?? new Set()).add(f.fil_id));
}
console.log('Fiches simulées, par type et origine (jugées par conversation) :');
console.table(Object.fromEntries(comptes));
for (const [type, code] of [['renvoi', 'renvoi'], ['adresse', 'modification_adresse']] as const) {
  const fils = [...parFil].filter(([, g]) => g.has(code)).map(([f]) => f);
  const couverts = fils.filter((f) => filsAvecFiche.get(type)?.has(f));
  console.log(`\n${type} : l'équipe l'a fait dans ${fils.length} conversations ; fiche simulée dans ${couverts.length}.`);
  const manques = new Map<string, number>();
  for (const f of fils) {
    if (couverts.includes(f)) continue;
    const premiers = equipe.filter((e) => e.fil_id === f).sort((a, b) => a.rang - b.rang);
    const k = premiers.map((e) => e.intention ?? '-').filter((x, i, l) => l.indexOf(x) === i).join('+');
    manques.set(k, (manques.get(k) ?? 0) + 1);
  }
  console.log('  sans fiche (intentions lues dans la conversation) :', [...manques].sort((a, b) => b[1] - a[1]));
}
await c.end();
