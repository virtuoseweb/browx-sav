'use client';
// Formulaire du bouton « Rembourser » (REMBOURSEMENT-EQUIPE-1219), côté navigateur pour une seule raison : la case de confirmation nomme le montant
// saisi et porte sa valeur en centimes (`value`), recalculée à chaque frappe, et se décoche quand le montant change. Le serveur relit tout
// (commandes-rembourser.ts : core/remboursement.ts montantSaisi, comparé à la valeur de la case) : une lecture différente ici refuse, jamais ne
// rembourse autre chose. Lecture et écriture locales seulement : aucun appel d'ici.
import { useState } from 'react';
import { REMBOURSER_EQUIPE } from '../../../../lib/vocabulaire-equipe.ts';
import { BoutonAction } from '../../../../components/conversation-client.tsx';

type Action = (donnees: FormData) => void | Promise<void>;

// Même lecture que core/remboursement.ts montantSaisi (« 12,50 », « 12.50 », « 12 ») ; le cœur n'est pas importé ici (ses lexiques iraient au navigateur).
function centimesDe(saisi: string): number | null {
  const m = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(saisi.replace(/[\s  €]/g, ''));
  if (m === null) return null;
  const c = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return c > 0 ? c : null;
}
const enEuros = (c: number): string => `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')} €`;

export function FormulaireRembourser({ action, dossierId, commande, restantCentimes }: { action: Action; dossierId: number; commande: string; restantCentimes: number | null }) {
  const [montant, setMontant] = useState(restantCentimes === null ? '' : enEuros(restantCentimes).replace(' €', ''));
  const [coche, setCoche] = useState(false);
  const centimes = centimesDe(montant);
  const id = `rembourser-${commande.replace('#', '')}`;
  return (
    <form action={action} className="formulaire" data-rembourser={commande}>
      <input type="hidden" name="dossier" value={dossierId} />
      <input type="hidden" name="commande" value={commande} />
      <p className="marge-nulle"><span className="dm-etiquette">{REMBOURSER_EQUIPE.commande} : </span><span className="fort">{commande}</span></p>
      <label className="champ-etiquete" htmlFor={`${id}-montant`}><span className="dm-etiquette">{REMBOURSER_EQUIPE.montant}</span></label>
      <input id={`${id}-montant`} name="montant" className="champ" inputMode="decimal" autoComplete="off" required value={montant} aria-describedby={`${id}-aide`}
        onChange={(e) => { setMontant(e.target.value); setCoche(false); }} />
      <p id={`${id}-aide`} className="caption secondaire marge-nulle">
        {restantCentimes === null ? REMBOURSER_EQUIPE.aideMontantNonLu : REMBOURSER_EQUIPE.aideMontant(enEuros(restantCentimes))}
      </p>
      <label className="champ-etiquete" htmlFor={`${id}-motif`}><span className="dm-etiquette">{REMBOURSER_EQUIPE.motif}</span></label>
      <textarea id={`${id}-motif`} name="motif" className="champ zone" required minLength={3} maxLength={200} rows={2} aria-describedby={`${id}-aide-motif`} />
      <p id={`${id}-aide-motif`} className="caption secondaire marge-nulle">{REMBOURSER_EQUIPE.aideMotif}</p>
      <label className="dm-fiche-case">
        <input type="checkbox" name="confirme" value={centimes === null ? '' : String(centimes)} checked={coche} disabled={centimes === null}
          onChange={(e) => setCoche(e.target.checked)} required data-confirme-montant={centimes ?? ''} />
        <span>{centimes === null ? REMBOURSER_EQUIPE.confirmeSansMontant(commande) : REMBOURSER_EQUIPE.confirme(enEuros(centimes), commande)}</span>
      </label>
      <p className="caption secondaire marge-nulle">{REMBOURSER_EQUIPE.suite}</p>
      <BoutonAction className="bouton bouton-principal" disabled={centimes === null || !coche} attributs={{ 'data-preparer-remboursement': commande }}>{REMBOURSER_EQUIPE.envoyer}</BoutonAction>
    </form>
  );
}
