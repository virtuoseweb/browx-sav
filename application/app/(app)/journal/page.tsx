// Journal du jour (tranche 4 du plan H9, docs/application.md, docs/ux-equipe.md §3.1 bis) : les lignes du rapport quotidien, jour par jour (minuit à
// minuit), avec un lien vers chaque demande. Page de l'équipe (aucune garde d'administration) ; entrée de navigation : « Aujourd'hui » (active aussi
// sur /journal, lib/role.ts) et le lien « Voir le journal du jour » de l'écran Aujourd'hui. Lecture seule : store/journal-jour.ts (lireJournal),
// composée par lib/journal.ts. Jour en GET (`?jour=AAAA-MM-JJ`), validé strictement ; un jour refusé ou futur montre aujourd'hui et le dit.
// Une lecture en échec se dit. Noms des clientes : même lecture que la liste des demandes (lib/noms-clients.ts, Shopify puis Gmail, bornée), rendue
// d'abord sans nom puis avec (Suspense) ; une lecture lente ou en panne ne retarde ni ne casse la page. Rien n'est gardé : le nom ne vit que le rendu.
import { Suspense } from 'react';
import type { ComponentProps } from 'react';
import { inArray } from 'drizzle-orm';
import { lireJournal } from '../../../../store/journal-jour.ts';
import type { JournalCompose } from '../../../../store/journal-jour.ts';
import { dossiers } from '../../../../store/schema.ts';
import { JournalDuJour } from '../../../components/journal-jour.tsx';
import { base } from '../../../lib/base.ts';
import { demandesEnAttenteCliente, sujetsDesDossiers } from '../../../lib/demandes-base.ts';
import { nomCourt, sujetAffiche } from '../../../lib/demandes.ts';
import { composerPage, estAujourdhui, fenetreDuJour, hrefDuJour, jourDeParis, jourVoisin, lireJour, titreDuJour } from '../../../lib/journal.ts';
import { nomsDesClientes } from '../../../lib/noms-clients.ts';
import { NAVIGATION } from '../../../lib/vocabulaire-equipe.ts';
import '../../../components/journal-jour.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${NAVIGATION.journal} · SAV Brow.X` };

type Props = ComponentProps<typeof JournalDuJour>;

// Nom court de la cliente de chaque demande : l'empreinte du demandeur et le n° de commande du dossier, une lecture groupée pour la page.
async function nomsDesDemandes(ids: number[]): Promise<Map<number, string | null>> {
  if (ids.length === 0) return new Map();
  const lignes = await base().db.select({ id: dossiers.id, hache: dossiers.demandeurHache, commande: dossiers.commande }).from(dossiers).where(inArray(dossiers.id, ids));
  const noms = await nomsDesClientes(new Map(lignes.map((l) => [l.id, { empreinte: l.hache, numeros: l.commande === null ? [] : [l.commande] }])));
  return new Map(lignes.map((l) => [l.id, l.hache === null || noms === null ? null : nomCourt(noms[l.hache]?.nom)]));
}

async function Nomme({ ids, ...props }: Props & { ids: number[] }) {
  const noms = await nomsDesDemandes(ids).catch(() => new Map<number, string | null>());
  return <JournalDuJour {...props} noms={noms} />;
}

export default async function PageJournal({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const r = await searchParams;
  const maintenant = new Date();
  const { jour, avis } = lireJour(r.jour, maintenant);
  const { debut, fin } = fenetreDuJour(jour, maintenant);
  const { db } = base();
  let journal: JournalCompose | null = null;
  let sujets = new Map<number, string | null>();
  let ids: number[] = [];
  try {
    journal = composerPage(await lireJournal(db, debut, fin, maintenant, { attenteCliente: demandesEnAttenteCliente }), jour, maintenant);
    ids = [...new Set(journal.sections.flatMap((s) => s.lignes.flatMap((l) => l.dossiers)))];
    const cles = await sujetsDesDossiers(db, ids).catch(() => new Map<number, string | null>());
    sujets = new Map(ids.map((id) => [id, cles.has(id) ? sujetAffiche(cles.get(id) ?? null) : null]));
  } catch {
    journal = null;
  }
  const aujourdhui = estAujourdhui(jour, maintenant);
  const props: Props = {
    journal,
    titre: titreDuJour(jour),
    precedent: hrefDuJour(jourVoisin(jour, -1)),
    suivant: aujourdhui ? null : hrefDuJour(jourVoisin(jour, 1)),
    aujourdhui: aujourdhui ? null : hrefDuJour(jourDeParis(maintenant)),
    avis,
    attenteAilleurs: !aujourdhui,
    sujets,
  };
  return <Suspense fallback={<JournalDuJour {...props} />}><Nomme {...props} ids={ids} /></Suspense>;
}
