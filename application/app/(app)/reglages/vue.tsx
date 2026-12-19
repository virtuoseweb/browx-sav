// Vue de /reglages, pure (props : lectures faites, rôle, retour, actions serveur) : la page la rend après lecture.ts, les specs la rendent par
// renderToStaticMarkup sur des lectures fixes (lib/reglages-rendu.spec.ts). Ce qui part seul (tête) et chaque rangée partagent les mêmes cartes.
import { ACTIONS_CARTES, CLE_ACTION, carteAction } from '../../../lib/actions-reglages.ts';
import { NAVIGATION } from '../../../lib/vocabulaire-equipe.ts';
import type { ActionPhrases } from './formulaire-phrases.tsx';
import type { Action } from './gabarits.tsx';
import { PHRASE_ILLISIBLE, PHRASE_PAUSE, entree, partSeul, phraseDeTete, reponsesSeules } from './inventaire.ts';
import type { LecturesReglages } from './lecture.ts';
import type { Contexte } from './rangees.tsx';
import { OuvrirAncre } from './ouvrir-ancre.tsx';
import { SectionAdministration, SectionLimites, SectionPrepare, SectionSeul, SectionTextes, Sommaire, Tete } from './sections.tsx';
import type { Retour } from './sections.tsx';

export function VueReglages({ l, role, q, changer, changerPhrases, lancer }: { l: LecturesReglages; role: 'equipe' | 'admin'; q: Retour; changer: Action; changerPhrases: ActionPhrases; lancer: Action }) {
  if (l.r === null) {
    return (
      <div className="rg-page" data-vue="illisible">
        <Tete titre={NAVIGATION.reglages} phrase={PHRASE_ILLISIBLE} part={[]} pause={false} illisible aConfirmer={null} aValider={null} role={role} action={changer} q={q} />
      </div>
    );
  }
  const r = l.r;
  const pause = l.etat.cas === 'pause' || r.interrupteur_arret?.effective === 'oui';
  const faits = l.faits ?? { aujourdhui: {}, versionApi: null, compteIllisible: true };
  const cartes = new Map(ACTIONS_CARTES.map((a) => [CLE_ACTION[a], carteAction(a, r, faits)]));
  const part = pause ? [] : partSeul(l.etat.sujets, ACTIONS_CARTES.map((a) => ({
    action: a, libelle: entree(CLE_ACTION[a])?.libelle ?? a, ancre: entree(CLE_ACTION[a])?.ancre ?? a, code: cartes.get(CLE_ACTION[a])!.effet.code,
  })), reponsesSeules(r, undefined, l.relanceValidee === true, l.reclamationValidee === true));
  const c: Contexte = { r, q, role, action: changer, phrases: changerPhrases, etat: l.etat, cartes, usage: l.usage, depenseMois: l.depenseMois, relanceValidee: l.relanceValidee === true, reclamationValidee: l.reclamationValidee === true };
  return (
    <div className="rg-page" data-vue={role}>
      <Tete titre={NAVIGATION.reglages} phrase={pause ? PHRASE_PAUSE : phraseDeTete(part)} part={part} pause={pause}
        illisible={false} aConfirmer={l.aConfirmer} aValider={l.aValider} role={role} action={changer} q={q} />
      <OuvrirAncre />
      <div className="rg-corps">
        <Sommaire role={role} />
        <div className="rg-sections">
          <SectionSeul c={c} />
          <SectionPrepare c={c} q={q} l={l} lancer={lancer} />
          <SectionLimites c={c} q={q} />
          <SectionTextes c={c} l={l} />
          {role === 'admin' && <SectionAdministration c={c} q={q} l={l} />}
        </div>
      </div>
    </div>
  );
}
