'use client';
// L'e-mail à la cliente, vu et modifiable avant « Je valide » (REMBOURSER-ET-PREVENIR-1225, lib/reponse-remboursement.ts). Un composant client pour une seule raison : le montant saisi
// remplace celui du texte à chaque frappe. Rien ne part d'ici : les champs suivent le formulaire, le serveur relit tout.
import { useState } from 'react';
import type { ReponseProposee } from '../lib/reponse-remboursement.ts';
import { REMBOURSEMENT } from '../lib/vocabulaire-equipe.ts';

const A_VENIR = '[montant]'; // lib/reponse-remboursement.ts MONTANT_A_VENIR (module serveur : la valeur est recopiée, égalité vérifiée par son test)

export function ReponseRemboursement({ r, id, montant, surChange }: { r: ReponseProposee; id: string; montant?: string | null; surChange?: (prevenir: boolean) => void }) {
  const [prevenir, setPrevenir] = useState(true);
  // Le texte est gardé avec le mot `[montant]` ; le montant saisi n'est posé qu'à l'affichage : il suit toujours le champ, sans effet ni décalage.
  const [texte, setTexte] = useState(r.texte);
  const montre = montant == null ? texte : texte.split(A_VENIR).join(montant);
  return (
    <div className="pile" data-reponse-remboursement={id}>
      <input type="hidden" name="reponse_fil" value={r.fil} />
      {r.vu !== null && <input type="hidden" name="reponse_vu" value={r.vu} />}
      {r.vuFil !== null && <input type="hidden" name="reponse_vu_fil" value={r.vuFil} />}
      <label className="dm-fiche-case">
        <input type="checkbox" name="prevenir" value="oui" checked={prevenir} onChange={(e) => { setPrevenir(e.target.checked); surChange?.(e.target.checked); }} />
        <span>{REMBOURSEMENT.prevenir}</span>
      </label>
      {prevenir && (
        <label className="champ-etiquete" htmlFor={`reponse-${id}`}>
          <span className="dm-etiquette">{REMBOURSEMENT.texteReponse}</span>
          <textarea id={`reponse-${id}`} name="reponse_texte" className="champ zone dm-zone" rows={9} maxLength={5000} required value={montre} onChange={(e) => setTexte(montant == null ? e.target.value : e.target.value.split(montant).join(A_VENIR))} aria-describedby={`reponse-${id}-aide`} />
          <span id={`reponse-${id}-aide`} className="caption secondaire">{REMBOURSEMENT.aideReponse}</span>
        </label>
      )}
    </div>
  );
}
