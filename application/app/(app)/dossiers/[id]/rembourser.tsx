// Bouton « Rembourser » de la page d'une demande (REMBOURSEMENT-EQUIPE-1219, demande de Brow.X du 2026-12-19) : un seul appel dans la page,
// <Rembourser dossierId commandes retour />. Montré quand la demande cite une commande (relue en base par l'action serveur, jamais une commande
// retrouvée « à confirmer »). Replié derrière « Rembourser » ; une fois ouvert, le formulaire propose ce qui reste à rembourser relu dans Shopify
// (lib/lecture-directe.ts lireMontantsShopify, sous Suspense : la page ne l'attend pas). Le formulaire prépare une fiche à valider
// (commandes-rembourser.ts) ; rien ne part vers Shopify ni vers la cliente d'ici.
import { Suspense } from 'react';
import { lireMontantsShopify } from '../../../../lib/lecture-directe.ts';
import { REMBOURSER_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import { MessageFocalise } from '../../../../components/conversation-client.tsx';
import { restantDemandeEquipe } from '../../../../../core/remboursement.ts';
import { preparerRemboursementEquipe } from './commandes-rembourser.ts';
import { FormulaireRembourser } from './rembourser-formulaire.tsx';
import type { ReponseProposee } from '../../../../lib/reponse-remboursement.ts';

const COMMANDES_MAX = 3;

// Retours de `?rembourser=` : liste fermée ; un code inconnu dit seulement que rien n'a été préparé.
export const retourRembourser = (code: string | null): { texte: string; erreur: boolean } | null =>
  code === null || code === '' ? null : Object.hasOwn(REMBOURSER_EQUIPE.retours, code) ? REMBOURSER_EQUIPE.retours[code as keyof typeof REMBOURSER_EQUIPE.retours] : REMBOURSER_EQUIPE.retourInconnu;

type Direct = { action: (f: FormData) => Promise<void>; retour: string; reponse: ReponseProposee | null };
async function FormulaireLu({ dossierId, commande, direct = null }: { dossierId: number; commande: string; direct?: Direct | null }) {
  const lu = await lireMontantsShopify(process.env, commande).catch(() => null);
  const r = lu !== null && lu.etat === 'ok' && lu.valeur !== null ? restantDemandeEquipe(lu.valeur) : null;
  if (r !== null && r.restant === 0) return <p className="caption secondaire marge-nulle" data-rien-a-rembourser={commande}>{REMBOURSER_EQUIPE.rienARembourser(commande)}</p>;
  return <FormulaireRembourser action={direct?.action ?? preparerRemboursementEquipe} dossierId={dossierId} commande={commande} restantCentimes={r?.restant ?? null} direct={direct === null ? null : { retour: direct.retour, reponse: direct.reponse }} />;
}

// En une étape, depuis « À confirmer » (REMBOURSER-ET-PREVENIR-1225) : montant relu dans Shopify, e-mail à la cliente montré, un seul clic.
export function RembourserIci({ dossierId, commande, direct }: { dossierId: number; commande: string; direct: Direct }) {
  return (
    <Suspense fallback={<p className="caption secondaire marge-nulle">{REMBOURSER_EQUIPE.lecture}</p>}>
      <FormulaireLu dossierId={dossierId} commande={commande} direct={direct} />
    </Suspense>
  );
}

export function Rembourser({ dossierId, commandes, retour }: { dossierId: number; commandes: readonly string[]; retour: string | null }) {
  const message = retourRembourser(retour);
  if (commandes.length === 0) return null;
  return (
    <section className="pile" data-bloc-rembourser aria-label={REMBOURSER_EQUIPE.titre}>
      {message !== null && (
        <MessageFocalise className={`message-etat ${message.erreur ? 'etat-attention' : 'etat-envoi'}`}
          attributs={{ 'data-retour-rembourser': retour !== null && Object.hasOwn(REMBOURSER_EQUIPE.retours, retour) ? retour : 'inconnu' }}>{message.texte}</MessageFocalise>
      )}
      <details className="dm-regle-confirmer" data-geste-replie="rembourser">
        <summary className="bouton bouton-secondaire">{REMBOURSER_EQUIPE.bouton}</summary>
        <div className="pile">
          {commandes.slice(0, COMMANDES_MAX).map((c) => (
            <Suspense key={c} fallback={<p className="caption secondaire marge-nulle">{REMBOURSER_EQUIPE.lecture}</p>}>
              <FormulaireLu dossierId={dossierId} commande={c} />
            </Suspense>
          ))}
        </div>
      </details>
    </section>
  );
}
