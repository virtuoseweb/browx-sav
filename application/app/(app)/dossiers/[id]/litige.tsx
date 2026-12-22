// Litige Futurlog sur la page d'une demande (LITIGES-FUTURLOG-1222) : à côté de « Rembourser ». Les litiges déjà notés (état et lien vers /litiges),
// puis le bouton replié « Noter un litige Futurlog ». `litiges` null (table absente ou lecture en échec) : rien, la page se lit sans ce bloc.
import Link from 'next/link';
import { MessageFocalise, BoutonAction } from '../../../../components/conversation-client.tsx';
import { ChoixCause } from '../../../../components/litiges-vues.tsx';
import { CAUSES, ETATS, LITIGES, retourLitige } from '../../../../lib/vocabulaire-litiges.ts';
import type { LitigeLu } from '../../../../../store/litiges.ts';
import { noterLitige } from './commandes-litige.ts';

export function LitigeDemande({ dossierId, commandes, litiges, retour }: { dossierId: number; commandes: readonly string[]; litiges: readonly LitigeLu[] | null; retour: string | null }) {
  if (litiges === null || (commandes.length === 0 && litiges.length === 0)) return null;
  const message = retourLitige(retour);
  return (
    <section className="pile" data-bloc-litige aria-label={LITIGES.titre}>
      {message !== null && (
        <MessageFocalise className={`message-etat ${message.erreur ? 'etat-attention' : 'etat-envoi'}`} attributs={{ 'data-retour-litige': String(retour) }}>{message.texte}</MessageFocalise>
      )}
      {litiges.map((l) => (
        <p key={l.id} className="marge-nulle" data-litige-note={l.id}>
          {LITIGES.deLaDemande(l.commande, CAUSES[l.cause], ETATS[l.etat])} <Link href="/litiges">{LITIGES.voirLitiges}</Link>
        </p>
      ))}
      {commandes.length > 0 && (
        <details className="dm-regle-confirmer" data-geste-replie="litige">
          <summary className="bouton bouton-secondaire">{LITIGES.noter}</summary>
          <form action={noterLitige} className="formulaire">
            <input type="hidden" name="dossier" value={dossierId} />
            <label className="champ-etiquete">
              <span>{LITIGES.commande}</span>
              <select name="commande" className="champ">{commandes.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            </label>
            <ChoixCause defaut="colis_perdu" />
            <label className="champ-etiquete">
              <span>{LITIGES.montant}</span>
              <input name="montant" className="champ" inputMode="decimal" autoComplete="off" />
            </label>
            <p className="caption secondaire marge-nulle">{LITIGES.noterAide}</p>
            <BoutonAction className="bouton bouton-principal">{LITIGES.noterEnvoyer}</BoutonAction>
          </form>
        </details>
      )}
    </section>
  );
}
