// Synthèse d'une tournée (SYNTHESE-TOURNEE-1224) : page de l'équipe, en lecture seule, ouverte depuis Aujourd'hui. Sans paramètre : la dernière tournée ;
// `?tournee=<n>` : une autre, sinon la dernière avec un avis. Lectures : lib/synthese-base.ts ; rendu : components/synthese-tournee.tsx. Les noms des clientes
// arrivent après (Suspense), comme au journal du jour : une lecture lente ou en panne ne retarde ni ne casse la page.
import { Suspense } from 'react';
import { SyntheseTournee } from '../../../components/synthese-tournee.tsx';
import type { ProprietesSynthese } from '../../../components/synthese-tournee.tsx';
import { base } from '../../../lib/base.ts';
import { sujetsDesDossiers } from '../../../lib/demandes-base.ts';
import { sujetAffiche } from '../../../lib/demandes.ts';
import { nomsDesDemandes } from '../../../lib/noms-clients.ts';
import { derniereTournee, lireSynthese, lireValidations, tourneeEtVoisines } from '../../../lib/synthese-base.ts';
import { dateTournee, hrefTournee, lireTournee } from '../../../lib/synthese.ts';
import { SYNTHESE } from '../../../lib/vocabulaire-synthese.ts';
import '../../../components/synthese-tournee.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: SYNTHESE.ongletNavigateur };

async function Nomme({ ids, ...props }: ProprietesSynthese & { ids: number[] }) {
  const noms = await nomsDesDemandes(ids).catch(() => new Map<number, string | null>());
  return <SyntheseTournee {...props} noms={noms} />;
}

export default async function PageSynthese({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tournee: brut } = await searchParams;
  const maintenant = new Date();
  const { db } = base();
  const props: ProprietesSynthese = {
    synthese: null, vide: false, titre: null, echec: false, avis: null, precedente: null, suivante: null, derniere: null,
    validations: await lireValidations(db, maintenant).catch(() => null), sujets: new Map(), maintenant,
  };
  try {
    const demandee = lireTournee(brut);
    let vue = demandee === null ? null : await tourneeEtVoisines(db, demandee);
    if (vue === null || vue.tournee === null) {
      if (brut !== undefined) props.avis = SYNTHESE.inconnue;
      const derniere = await derniereTournee(db);
      vue = derniere === null ? null : await tourneeEtVoisines(db, derniere.id);
    }
    if (vue === null || vue.tournee === null) props.vide = true;
    else {
      props.titre = SYNTHESE.tournee(dateTournee(vue.tournee.debut));
      props.echec = vue.tournee.echec;
      props.precedente = vue.precedente === null ? null : hrefTournee(vue.precedente);
      props.suivante = vue.suivante === null ? null : hrefTournee(vue.suivante);
      props.derniere = vue.suivante === null ? null : '/synthese';
      props.synthese = await lireSynthese(db, vue.tournee.id, maintenant);
    }
  } catch {
    props.synthese = null;
    props.vide = false;
  }
  const s = props.synthese;
  const aValider = [...new Set((props.validations ?? []).map((v) => v.dossier))];
  const cles = await sujetsDesDossiers(db, aValider).catch(() => new Map<number, string | null>());
  props.sujets = new Map(aValider.map((id) => [id, cles.has(id) ? sujetAffiche(cles.get(id) ?? null) : null]));
  const ids = [...new Set([...aValider, ...(s === null ? [] : [...s.aVous, ...s.traitees, ...s.suivies].map((l) => l.dossier))])];
  return <Suspense fallback={<SyntheseTournee {...props} />}><Nomme {...props} ids={ids} /></Suspense>;
}
