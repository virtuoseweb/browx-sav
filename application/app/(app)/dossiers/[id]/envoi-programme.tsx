// Réponses de l'équipe programmées (réunion du 21/12, délai d'envoi de 5 minutes gardé) : tant qu'une réponse attend, son texte reste visible
// (relu dans le brouillon Gmail qui le garde, jamais en base), avec la mention « En cours d'envoi » et l'heure de départ prévue ; la page se
// rafraîchit seule ; une fois partie, une marque verte « Partie » la remplace pendant 30 minutes. Annuler reste possible tant qu'elle est programmée.
import { Suspense } from 'react';
import 'server-only';
import { BoutonAction, GarderTexteAnnule } from '../../../../components/conversation-client.tsx';
import { Rafraichir } from '../../../../components/rafraichir.tsx';
import { Marqueur } from '../../../../lib/affichage.tsx';
import { departPrevu, texteDuBrouillonManuel } from '../../../../lib/envoi-manuel.ts';
import type { FilsAffiches, Lecture } from '../../../../lib/lecture-directe.ts';
import { heureParis } from '../../../../lib/repere-demande.ts';
import { BOUTONS, REPONSE_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import type { ElementChronologie } from '../../../../../store/vue-client.ts';

type EnvoiManuel = Extract<ElementChronologie, { genre: 'envoi_manuel' }>;
export const PARTIE_AFFICHEE_MS = 30 * 60_000;

// Texte du dernier brouillon de l'équipe du fil (marqué par LIGNE_MANUEL), sans la ligne marqueur ; null : pas encore lu ou absent.
async function TexteProgramme({ lecture, filId, cle }: { lecture: Promise<Lecture<FilsAffiches>> | null; filId: string; cle: string }) {
  const l = lecture === null ? null : await lecture.catch(() => null);
  if (l?.etat !== 'ok') return null;
  const brouillon = (l.valeur.fils.find((f) => f.id === filId)?.messages ?? [])
    .filter((m) => m.brouillon && texteDuBrouillonManuel(m.texte) !== null).sort((a, b) => b.date - a.date)[0];
  if (brouillon === undefined) return null;
  const texte = texteDuBrouillonManuel(brouillon.texte) ?? '';
  return (
    <>
      <blockquote className="dm-attente-texte corps-texte" data-texte-programme>{texte}</blockquote>
      <GarderTexteAnnule cle={cle} texte={texte} />
    </>
  );
}

export function EnvoisProgrammes({ dossierId, attente, enAttente, chronologie, lecture, maintenant, annuler }: {
  dossierId: number; attente: readonly { id: number; statut: string }[]; enAttente: string; chronologie: readonly ElementChronologie[];
  lecture: Promise<Lecture<FilsAffiches>> | null; maintenant: Date; annuler: (f: FormData) => Promise<void>;
}) {
  const manuels = new Map(chronologie.filter((e): e is EnvoiManuel => e.genre === 'envoi_manuel').map((e) => [e.id, e]));
  const parties = [...manuels.values()].filter((e) => e.statut === 'envoye' && maintenant.getTime() - e.le.getTime() < PARTIE_AFFICHEE_MS);
  if (attente.length === 0 && parties.length === 0) return null;
  return (
    <>
      {attente.length > 0 && <Rafraichir />}
      {attente.map((b) => {
        const e = manuels.get(b.id);
        const depart = e === undefined ? null : departPrevu(e.le);
        return (
          <div key={b.id} className="dm-attente" data-attente={b.id} data-envoi-etat="en-cours" role="status">
            <p className="marge-nulle dm-attente-tete">
              <Marqueur famille="etat-attention">En cours d’envoi</Marqueur>
              <span>{b.statut === 'planifie' ? enAttente : `${REPONSE_EQUIPE[b.statut as keyof typeof REPONSE_EQUIPE]}.`}</span>
              {depart !== null && depart.getTime() > maintenant.getTime() && <span className="caption secondaire">Départ prévu vers {heureParis(depart)} (heure de Paris).</span>}
            </p>
            {e !== undefined && <Suspense fallback={null}><TexteProgramme lecture={lecture} filId={e.filId} cle={`reponse-demande-${dossierId}`} /></Suspense>}
            {b.statut === 'planifie' && (
              <form action={annuler} className="form-ligne">
                <input type="hidden" name="dossier" value={dossierId} />
                <input type="hidden" name="id" value={b.id} />
                <BoutonAction className="bouton bouton-secondaire" attributs={{ 'data-annuler': String(b.id) }}>{BOUTONS.annuler}</BoutonAction>
              </form>
            )}
          </div>
        );
      })}
      {parties.map((e) => (
        <div key={e.id} className="dm-attente" data-envoi-etat="partie" data-partie={e.id} role="status">
          <p className="marge-nulle dm-attente-tete">
            <Marqueur famille="etat-envoi">Partie</Marqueur>
            <span>{REPONSE_EQUIPE.envoye} à {heureParis(e.le)}. Elle figure dans la conversation ci-dessus.</span>
          </p>
        </div>
      ))}
    </>
  );
}
