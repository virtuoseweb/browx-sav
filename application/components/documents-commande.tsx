'use client';
// Fichiers de l'ordinateur, guide PURE K et liste de l'équipe (DOCUMENTS-EQUIPE-1228), attestations, puis factures et documents de la commande (FACTURES-1219), posés dans le formulaire « Répondre » d'une demande : choisir la commande, cocher les
// documents à joindre (facture, avoir, bon de livraison, reçu, formulaire de retour), corriger la facture (nom, société, adresse de facturation,
// n° de TVA) et la voir en PDF avant d'envoyer. « Voir » ouvre le PDF dans un nouvel onglet (lecture seule) ; rien ne part d'ici : les cases et
// les champs partent avec la réponse, au clic « Envoyer », et le PDF est fabriqué à ce moment-là depuis Shopify.
import { startTransition, useActionState, useEffect, useId, useRef, useState } from 'react';
import { remplirFactureIa } from '../app/(app)/dossiers/[id]/commandes-facture-ia.ts';
import type { EtatFactureIa } from '../app/(app)/dossiers/[id]/commandes-facture-ia.ts';
import { useSearchParams } from 'next/navigation';
import { DOCUMENTS_MAX, PIECES_MAX_OCTETS } from '../../core/fichiers-joints.ts';
import { tailleLisible } from '../lib/taille-lisible.ts';
import { ATTESTATIONS, DOCUMENTS, GUIDES, REFUS_FICHIER } from '../lib/vocabulaire-factures.ts';
import type { CleAttestation } from '../lib/vocabulaire-factures.ts';
import { ChoixFichiers } from './choix-fichiers.tsx';

const TYPES = ['facture', 'avoir', 'bon_livraison', 'recu', 'retour'] as const;
type Type = (typeof TYPES)[number];
type Coche = Type | CleAttestation | `equipe-${number}`;
export interface DocumentPropose { id: number; titre: string; taille: number } // store/documents-equipe.ts, sans les octets
const GUIDE_OCTETS = 3_500_000;

const REPOS: EtatFactureIa = { statut: 'repos', correction: {}, version: 0 };

export function DocumentsCommande({ dossierId, commandes, tvaLue, ouvert = false, pro = false, dejaCoches = [], documentsEquipe }: { documentsEquipe: readonly DocumentPropose[] | null; dejaCoches?: readonly Type[]; dossierId: number; commandes: string[]; tvaLue: string | null; ouvert?: boolean; pro?: boolean }) {
  const id = useId();
  const racine = useRef<HTMLDetailsElement>(null);
  const [commande, setCommande] = useState(commandes[0] ?? '');
  const [coches, setCoches] = useState<Set<Coche>>(new Set(dejaCoches));
  const [corr, setCorr] = useState({ nom: '', societe: '', adresse: '', tva: tvaLue ?? '', remarque: '' });
  // DOCUMENTS-EQUIPE-1228 : place prise dans l'e-mail ; au-delà, la case ne se coche pas et la page dit pourquoi, sans attendre l'envoi.
  const [fichiers, setFichiers] = useState<readonly File[]>([]);
  const [plein, setPlein] = useState<'trop_de_documents' | 'documents_trop_lourds' | null>(null);
  const poids = (t: Coche): number => (t === 'guide_pure_k' ? GUIDE_OCTETS : documentsEquipe?.find((d) => t === `equipe-${d.id}`)?.taille ?? 0);
  const octetsCoches = [...coches].reduce((n, t) => n + poids(t), 0);
  const nombre = coches.size + fichiers.length;
  // Un envoi refusé revient ici sans les documents (un navigateur ne rend jamais un fichier à un formulaire) : le dire, sinon la réponse repartirait sans eux.
  const [rappel, setRappel] = useState(false);
  const adresse = useSearchParams()?.toString() ?? '';
  const depart = useRef(dejaCoches);
  useEffect(() => {
    const formulaire = racine.current?.closest('form');
    const cle = `documents-demande-${dossierId}`;
    const memoire = (f: (s: Storage) => void) => { try { f(window.sessionStorage); } catch { /* stockage indisponible : aucun rappel */ } };
    // Refus ou réponse programmée annulée (mêmes cas que ChampReponse, qui rend le texte). Le rappel reste après « Fermer » : seul un nouvel envoi l'efface.
    const verifier = () => memoire((s) => {
      const q = new URLSearchParams(window.location.search);
      if (!(q.has('refus') || q.get('manuel') === 'annule') || s.getItem(cle) !== '1') return;
      s.removeItem(cle);
      setRappel(true);
    });
    const noter = () => memoire((s) => { setRappel(false); if (racine.current?.dataset.joints === '0') s.removeItem(cle); else s.setItem(cle, '1'); });
    const vider = () => { setCoches(new Set(depart.current)); setPlein(null); verifier(); };
    verifier();
    formulaire?.addEventListener('submit', noter);
    formulaire?.addEventListener('reset', vider);
    return () => { formulaire?.removeEventListener('submit', noter); formulaire?.removeEventListener('reset', vider); };
  }, [adresse, dossierId]);
  const corrige = [corr.nom, corr.societe, corr.adresse, corr.tva].some((v) => v.trim() !== '');
  const [ia, lancerIa, iaEnCours] = useActionState(remplirFactureIa, REPOS);
  const vue = useRef(0);
  useEffect(() => {
    if (ia.version === vue.current) return;
    vue.current = ia.version;
    if (ia.statut !== 'ok') return;
    setCorr((avant) => ({
      ...avant,
      // Ce que la personne a déjà écrit reste.
      nom: avant.nom || (ia.correction.nom ?? ''), societe: avant.societe || (ia.correction.societe ?? ''),
      adresse: avant.adresse || (ia.correction.adresse ?? ''), tva: avant.tva || (ia.correction.tva ?? ''),
    }));
  }, [ia]);
  const demanderIa = () => {
    const f = new FormData();
    f.set('dossier', String(dossierId));
    startTransition(() => lancerIa(f));
  };

  // Facture cochée et correction en cours de lecture : l'envoi attend, sinon la facture d'origine partirait à la place de la corrigée.
  const caseFacture = useRef<HTMLInputElement>(null);
  const attendLaCorrection = iaEnCours && coches.has('facture');
  useEffect(() => { caseFacture.current?.setCustomValidity(attendLaCorrection ? DOCUMENTS.iaAttendre : ''); }, [attendLaCorrection]);
  // FACTURE-PREPAREE-1228 (#19988) : facture cochée d'avance : la correction qu'elle demande se remplit seule, une fois, quand le formulaire s'ouvre à l'écran (jamais pour une
  // page seulement parcourue). La personne relit, ouvre le PDF et envoie en un clic.
  const demande = useRef(false);
  const facturePreparee = dejaCoches.includes('facture') && commandes.length > 0;
  useEffect(() => {
    const e = racine.current;
    if (!facturePreparee || e === null || typeof IntersectionObserver === 'undefined') return;
    const o = new IntersectionObserver((vus) => {
      if (demande.current || !vus.some((v) => v.isIntersecting)) return;
      demande.current = true;
      o.disconnect();
      const f = new FormData();
      f.set('dossier', String(dossierId));
      startTransition(() => lancerIa(f));
    });
    o.observe(e);
    return () => o.disconnect();
  }, [facturePreparee, dossierId, lancerIa]);

  const url = (type: Type): string => {
    const q = new URLSearchParams({ commande, type });
    if (type === 'facture' || type === 'recu') for (const [k, v] of Object.entries(corr)) if (v.trim() !== '') q.set(k, v.trim());
    return `/api/facture?${q.toString()}`;
  };
  const basculer = (t: Coche) => {
    const n = new Set(coches);
    const trop = n.has(t) ? null : nombre + 1 > DOCUMENTS_MAX ? 'trop_de_documents' as const
      : octetsCoches + poids(t) + fichiers.reduce((s, f) => s + f.size, 0) > PIECES_MAX_OCTETS ? 'documents_trop_lourds' as const : null;
    setPlein(trop);
    if (trop !== null) return;
    if (!n.delete(t)) n.add(t);
    setCoches(n);
  };
  const ligne = (t: Coche, champ: string, valeur: string | number, libelle: string, voir: string, detail: string | null = null) => (
    <li key={t} className="form-ligne">
      <label className="dm-document-case">
        <input type="checkbox" name={champ} value={valeur} checked={coches.has(t)} onChange={() => basculer(t)} />{' '}
        <span data-texte-cliente={champ === 'documents_equipe' ? '' : undefined}>{libelle}</span>{detail !== null && <span className="caption secondaire"> {detail}</span>}
      </label>
      <a className="bouton bouton-secondaire" href={voir} target="_blank" rel="noopener" data-voir-document={t}>{DOCUMENTS.voir}<span className="masque" data-texte-cliente={champ === 'documents_equipe' ? '' : undefined}> {libelle}</span></a>
    </li>
  );
  const champ = (k: keyof typeof corr, etiquette: string, multi = false) => (
    <label className="champ-etiquete">
      <span className="dm-etiquette">{etiquette}</span>
      {multi
        ? <textarea className="champ" name={`fac_${k}`} rows={3} maxLength={300} value={corr[k]} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />
        : <input className="champ" name={`fac_${k}`} maxLength={120} value={corr[k]} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />}
    </label>
  );

  return (
    <details ref={racine} className="dm-documents" data-documents="" data-joints={nombre} open={ouvert || nombre > 0 || rappel || undefined}>
      <summary className="fort">{nombre > 0 ? DOCUMENTS.resumeCoches(nombre) : DOCUMENTS.titre}</summary>
      <div className="dm-documents-corps">
        {rappel && nombre === 0 && <p className="message-etat etat-attention marge-nulle" role="status" data-rechoisir="">{DOCUMENTS.rechoisir}</p>}
        <p className="dm-etiquette marge-nulle">{DOCUMENTS.fichiers}</p>
        {documentsEquipe === null ? <p className="caption secondaire marge-nulle" data-fichiers-indisponibles="">{DOCUMENTS.pasPrets}</p>
          : <ChoixFichiers nom="fichiers" plusieurs place={{ octets: PIECES_MAX_OCTETS - octetsCoches, nombre: DOCUMENTS_MAX - coches.size }} change={setFichiers} />}
        <p className="dm-etiquette marge-nulle" id={`${id}-equipe`}>{DOCUMENTS.equipe}</p>
        <ul className="dm-documents-liste" aria-labelledby={`${id}-equipe`}>
          {GUIDES.map((t) => ligne(t, 'attestations', t, DOCUMENTS.attestation[t], `/api/attestation?type=${t}`))}
          {documentsEquipe?.map((d) => ligne(`equipe-${d.id}`, 'documents_equipe', d.id, d.titre, `/api/document-equipe?id=${d.id}`, tailleLisible(d.taille)))}
        </ul>
        {/* Nouvel onglet : le texte écrit et les fichiers choisis restent ici. */}
        <p className="caption marge-nulle"><a href="/modeles/documents" target="_blank" rel="noopener" data-gerer-documents="">{DOCUMENTS.gerer}{DOCUMENTS.nouvelOnglet}</a></p>
        {plein !== null && <p className="message-erreur" role="alert" data-refus-fichier={plein}>{REFUS_FICHIER[plein]}</p>}
        <p className="dm-etiquette marge-nulle" id={`${id}-attestations`}>{DOCUMENTS.attestations}</p>
        <ul className="dm-documents-liste" aria-labelledby={`${id}-attestations`}>
          {ATTESTATIONS.map((t) => ligne(t, 'attestations', t, DOCUMENTS.attestation[t], `/api/attestation?type=${t}`))}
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
                <input ref={t === 'facture' ? caseFacture : undefined} type="checkbox" name="doc_types" value={t} checked={coches.has(t)} onChange={() => basculer(t)} />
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
