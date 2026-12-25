'use client';
// Factures et documents de la commande (FACTURES-1219), posés dans le formulaire « Répondre » d'une demande : choisir la commande, cocher les
// documents à joindre (facture, avoir, bon de livraison, reçu, formulaire de retour), corriger la facture (nom, société, adresse de facturation,
// n° de TVA) et la voir en PDF avant d'envoyer. « Voir » ouvre le PDF dans un nouvel onglet (lecture seule) ; rien ne part d'ici : les cases et
// les champs partent avec la réponse, au clic « Envoyer », et le PDF est fabriqué à ce moment-là depuis Shopify.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import { remplirFactureIa } from '../app/(app)/dossiers/[id]/commandes-facture-ia.ts';
import type { EtatFactureIa } from '../app/(app)/dossiers/[id]/commandes-facture-ia.ts';
import { ATTESTATIONS, DOCUMENTS } from '../lib/vocabulaire-factures.ts';

const TYPES = ['facture', 'avoir', 'bon_livraison', 'recu', 'retour'] as const;
type Type = (typeof TYPES)[number];
type Coche = Type | (typeof ATTESTATIONS)[number];

const REPOS: EtatFactureIa = { statut: 'repos', correction: {}, version: 0 };

export function DocumentsCommande({ dossierId, commandes, tvaLue, ouvert = false, pro = false, dejaCoches = [] }: { dejaCoches?: readonly Type[]; dossierId: number; commandes: string[]; tvaLue: string | null; ouvert?: boolean; pro?: boolean }) {
  const id = useId();
  const racine = useRef<HTMLDetailsElement>(null);
  const [commande, setCommande] = useState(commandes[0] ?? '');
  const [coches, setCoches] = useState<Set<Coche>>(new Set(dejaCoches));
  const [corr, setCorr] = useState({ nom: '', societe: '', adresse: '', tva: tvaLue ?? '', remarque: '' });
  const corrige = [corr.nom, corr.societe, corr.adresse, corr.tva].some((v) => v.trim() !== '');
  const [ia, lancerIa, iaEnCours] = useActionState(remplirFactureIa, REPOS);
  const vue = useRef(0);
  useEffect(() => {
    if (ia.version === vue.current) return;
    vue.current = ia.version;
    if (ia.statut !== 'ok') return;
    setCorr((avant) => ({
      ...avant,
      nom: ia.correction.nom ?? avant.nom, societe: ia.correction.societe ?? avant.societe,
      adresse: ia.correction.adresse ?? avant.adresse, tva: ia.correction.tva ?? avant.tva,
    }));
  }, [ia]);
  const demanderIa = () => {
    const f = new FormData();
    f.set('dossier', String(dossierId));
    startTransition(() => lancerIa(f));
  };

  const url = (type: Type): string => {
    const q = new URLSearchParams({ commande, type });
    if (type === 'facture' || type === 'recu') for (const [k, v] of Object.entries(corr)) if (v.trim() !== '') q.set(k, v.trim());
    return `/api/facture?${q.toString()}`;
  };
  const basculer = (t: Coche) => setCoches((avant) => {
    const n = new Set(avant);
    if (n.has(t)) n.delete(t);
    else n.add(t);
    return n;
  });
  const champ = (k: keyof typeof corr, etiquette: string, multi = false) => (
    <label className="champ-etiquete">
      <span className="dm-etiquette">{etiquette}</span>
      {multi
        ? <textarea className="champ" name={`fac_${k}`} rows={3} maxLength={300} value={corr[k]} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />
        : <input className="champ" name={`fac_${k}`} maxLength={120} value={corr[k]} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />}
    </label>
  );

  return (
    <details ref={racine} className="dm-documents" data-documents="" open={ouvert || coches.size > 0 || undefined}>
      <summary className="fort">{coches.size > 0 ? DOCUMENTS.resumeCoches(coches.size) : DOCUMENTS.titre}</summary>
      <div className="dm-documents-corps">
        <p className="dm-etiquette marge-nulle" id={`${id}-attestations`}>{DOCUMENTS.attestations}</p>
        <ul className="dm-documents-liste" aria-labelledby={`${id}-attestations`}>
          {ATTESTATIONS.map((t) => (
            <li key={t} className="form-ligne">
              <label className="dm-document-case">
                <input type="checkbox" name="attestations" value={t} checked={coches.has(t)} onChange={() => basculer(t)} />{' '}{DOCUMENTS.attestation[t]}
              </label>
              <a className="bouton bouton-secondaire" href={`/api/attestation?type=${t}`} target="_blank" rel="noopener" data-voir-document={t}>{DOCUMENTS.voir}</a>
            </li>
          ))}
        </ul>
        {commandes.length > 0 && <>
        {commandes.length === 1 ? <input type="hidden" name="doc_commande" value={commande} /> : (
          <label className="champ-etiquete">
            <span className="dm-etiquette">{DOCUMENTS.commande}</span>
            <select className="champ" name="doc_commande" value={commande} onChange={(e) => setCommande(e.target.value)}>
              {commandes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        <ul className="dm-documents-liste" aria-label={DOCUMENTS.liste}>
          {TYPES.map((t) => (
            <li key={t} className="form-ligne">
              <label className="dm-document-case">
                <input type="checkbox" name="doc_types" value={t} checked={coches.has(t)} onChange={() => basculer(t)} />
                {' '}{t === 'facture' && corrige ? (pro ? DOCUMENTS.factureRectificative : DOCUMENTS.factureCorrigee) : DOCUMENTS.type[t]}
              </label>
              <a className="bouton bouton-secondaire" href={url(t)} target="_blank" rel="noopener" data-voir-document={t}>{DOCUMENTS.voir}</a>
            </li>
          ))}
        </ul>
        <fieldset className="dm-documents-correction" aria-describedby={`${id}-aide`}>
          <legend className="fort">{DOCUMENTS.corriger}</legend>
          <div className="form-ligne">
            <button type="button" className="bouton bouton-secondaire" onClick={demanderIa} disabled={iaEnCours} data-facture-ia="">
              {iaEnCours ? DOCUMENTS.iaEnCours : DOCUMENTS.ia}
            </button>
            {ia.version > 0 && !iaEnCours && <span className="caption secondaire" role="status">{DOCUMENTS.iaIssue[ia.statut]}</span>}
          </div>
          <p id={`${id}-aide`} className="caption secondaire marge-nulle">{corrige ? (pro ? DOCUMENTS.aideCorrigePro : DOCUMENTS.aideCorrige) : DOCUMENTS.aideVide}</p>
          {champ('nom', DOCUMENTS.nom)}
          {champ('societe', DOCUMENTS.societe)}
          {champ('adresse', DOCUMENTS.adresse, true)}
          {champ('tva', DOCUMENTS.tva)}
          {champ('remarque', DOCUMENTS.remarque, true)}
          {tvaLue !== null && corr.tva === tvaLue && <p className="caption secondaire marge-nulle">{DOCUMENTS.tvaLue}</p>}
        </fieldset>
        </>}
        <p className="caption secondaire marge-nulle">{DOCUMENTS.envoi}</p>
      </div>
    </details>
  );
}
