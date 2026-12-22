'use client';
// Éditeur d'un e-mail automatique (EMAILS-AUTO-1222) : réglages et texte à gauche, aperçu à droite, tel qu'il partira (même HTML que l'envoi,
// core/emails-auto.ts htmlEmail). Le formulaire part par une transition, non par `action` : un refus garde le texte saisi. L'activation porte sur le
// texte enregistré, donc elle attend l'enregistrement.
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ChampsDynamiques } from './champs-dynamiques.tsx';
import { basculerEmailAuto, ecrireEmailAuto, enregistrerEmailAuto } from '../app/(app)/emails/automatiques/commandes-emails-auto.ts';
import type { EtatRedaction } from '../app/(app)/emails/automatiques/commandes-emails-auto.ts';
import { CHAMPS_EMAIL, EMAILS_AUTO as M, EVENEMENT_EQUIPE, PIECE_EMAIL, delaiEnMots, doublonShopify } from '../lib/vocabulaire-emails-auto.ts';
import { EVENEMENTS, EXEMPLE, LIMITES_EMAIL, TEXTES_DEPART, estEvenement, htmlEmail, piecesDe, rendreEmail, variablesDe } from '../../core/emails-auto.ts';
import type { Evenement } from '../../core/emails-auto.ts';

export interface EmailEdite { id: number | null; vuLe: string; actif: boolean; intitule: string; evenement: Evenement; delai: number; piece: string; sujet: string; contenu: string }
const DELAIS = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30];
const REPOS: EtatRedaction = { statut: 'repos', sujet: '', contenu: '', message: '', version: 0 };

export function EditeurEmailAuto({ initial, admin }: { initial: EmailEdite; admin: boolean }) {
  const [e, setE] = useState(initial);
  const [etat, enregistrer, enCours] = useActionState(enregistrerEmailAuto, { refus: null, version: 0 });
  const [ia, ecrire, iaEnCours] = useActionState(ecrireEmailAuto, REPOS);
  const [consigne, setConsigne] = useState('');
  const [avantIa, setAvantIa] = useState<{ sujet: string; contenu: string } | null>(null);
  const [modifieDepuisDepart, setModifieDepuisDepart] = useState(initial.id !== null);
  const modifie = initial.id === null || (['intitule', 'evenement', 'delai', 'piece', 'sujet', 'contenu'] as const).some((k) => e[k] !== initial[k]);
  const changer = (p: Partial<EmailEdite>) => {
    if (p.sujet !== undefined || p.contenu !== undefined) setModifieDepuisDepart(true);
    setE((x) => ({ ...x, ...p }));
  };
  // Nouvel e-mail dont le texte n'est pas encore touché : le texte de départ suit le moment choisi. Sinon le texte reste, le document est gardé s'il va.
  const choisirEvenement = (v: string) => {
    if (!estEvenement(v)) return;
    const d = TEXTES_DEPART[v];
    setE((x) => (modifieDepuisDepart
      ? { ...x, evenement: v, piece: (piecesDe(v) as readonly string[]).includes(x.piece) ? x.piece : '' }
      : { ...x, evenement: v, sujet: d.sujet, contenu: d.contenu, piece: d.piece ?? '', intitule: x.intitule === EVENEMENT_EQUIPE[x.evenement].nom ? EVENEMENT_EQUIPE[v].nom : x.intitule }));
  };
  const derniere = useRef(0);
  useEffect(() => {
    if (ia.version === derniere.current) return;
    derniere.current = ia.version;
    if (ia.statut === 'ok') changer({ sujet: ia.sujet, contenu: ia.contenu });
    else setAvantIa(null);
  }, [ia]);
  const soumettre = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    startTransition(() => enregistrer(f));
  };
  const demanderIa = () => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ evenement: e.evenement, sujet: e.sujet, contenu: e.contenu, consigne })) f.set(k, v);
    setAvantIa({ sujet: e.sujet, contenu: e.contenu });
    startTransition(() => ecrire(f));
  };
  const texte = rendreEmail(e.contenu, EXEMPLE).texte;
  const doublon = doublonShopify(e.evenement);
  const delais = DELAIS.includes(e.delai) ? DELAIS : [...DELAIS, e.delai].sort((a, b) => a - b);
  return (
    <div className="ea-editeur" data-email-auto={e.id ?? 'nouveau'}>
      <div className="ea-colonne">
        <form className="carte formulaire" onSubmit={soumettre}>
          {e.id !== null && <input type="hidden" name="id" value={e.id} />}
          <input type="hidden" name="vu_le" value={initial.vuLe} />
          <label className="ea-etiquette">{M.nom}
            <input className="champ" name="intitule" value={e.intitule} maxLength={LIMITES_EMAIL.intitule} required onChange={(v) => changer({ intitule: v.target.value })} />
          </label>
          <div className="ea-reglages">
            <label className="ea-etiquette">{M.evenement}
              <select className="champ" name="evenement" value={e.evenement} onChange={(v) => choisirEvenement(v.target.value)}>
                {EVENEMENTS.map((x) => <option key={x} value={x}>{EVENEMENT_EQUIPE[x].nom}</option>)}
              </select>
            </label>
            <label className="ea-etiquette">{M.delai}
              <select className="champ" name="delai" value={e.delai} onChange={(v) => changer({ delai: Number(v.target.value) })}>
                {delais.map((j) => <option key={j} value={j}>{delaiEnMots(j)}</option>)}
              </select>
            </label>
            <label className="ea-etiquette">{M.piece}
              <select className="champ" name="piece" value={e.piece} onChange={(v) => changer({ piece: v.target.value })}>
                <option value="">{M.sansPiece}</option>
                {piecesDe(e.evenement).map((p) => <option key={p} value={p}>{PIECE_EMAIL[p]}</option>)}
              </select>
            </label>
          </div>
          <p className="secondaire marge-nulle">{EVENEMENT_EQUIPE[e.evenement].quand}</p>
          <label className="ea-etiquette">{M.sujet}
            <input className="champ" name="sujet" value={e.sujet} maxLength={LIMITES_EMAIL.sujet} required onChange={(v) => changer({ sujet: v.target.value })} />
          </label>
          <label className="ea-etiquette">{M.texte}
            <textarea className="champ zone ea-texte" name="contenu" value={e.contenu} maxLength={LIMITES_EMAIL.contenu} required rows={14} onChange={(v) => changer({ contenu: v.target.value })} />
          </label>
          <ChampsDynamiques cible=".ea-texte" mode="marqueur" titre={M.champs} champs={variablesDe(e.evenement).map((nom) => ({ nom, libelle: CHAMPS_EMAIL[nom] }))} />
          <details className="ea-ia">
            <summary>{M.iaTitre}</summary>
            <div className="formulaire">
              <label className="ea-etiquette">{M.iaAide}
                <textarea className="champ zone ea-consigne" value={consigne} maxLength={600} rows={2} onChange={(v) => setConsigne(v.target.value)} />
              </label>
              <div className="form-ligne">
                <button type="button" className="bouton bouton-secondaire" onClick={demanderIa} disabled={iaEnCours || consigne.trim() === ''}>{iaEnCours ? M.iaEnCours : M.iaBouton}</button>
                {avantIa !== null && ia.statut === 'ok' && !iaEnCours && (
                  <button type="button" className="bouton bouton-secondaire" onClick={() => { changer(avantIa); setAvantIa(null); }}>{M.iaAnnuler}</button>
                )}
              </div>
              {ia.statut !== 'repos' && !iaEnCours && <p className="marge-nulle" role="status" data-ia={ia.statut}>{ia.message}</p>}
            </div>
          </details>
          {etat.refus !== null && !enCours && <p className="message-etat etat-attention" role="alert" data-refus>{etat.refus}</p>}
          <button type="submit" className="bouton bouton-principal" disabled={enCours || !modifie}>{enCours ? M.enregistrement : M.enregistrer}</button>
        </form>
        {e.id !== null && (
          <section className="carte" aria-labelledby="ea-envoi" data-actif={initial.actif}>
            <h2 id="ea-envoi" className="ea-titre">{M.envoiTitre}</h2>
            <p className="marge-nulle">{initial.actif ? M.actifNote : M.coupeNote} <span className="secondaire">{M.quandPart}</span></p>
            {!initial.actif && doublon !== null && <p className="message-etat etat-attention" data-doublon>{doublon}</p>}
            {!initial.actif && e.piece === 'facture' && <p className="message-etat etat-attention">{M.factureDoublon}</p>}
            {!initial.actif && !admin ? <p className="secondaire marge-nulle">{M.reserve}</p> : (
              <form action={basculerEmailAuto} className="formulaire">
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="vu_le" value={initial.vuLe} />
                <input type="hidden" name="vers" value={initial.actif ? 'coupe' : 'active'} />
                {!initial.actif && (
                  <label className="ea-case"><input type="checkbox" name="relu" value="oui" required disabled={modifie} /><span>{M.activerCase} <span className="secondaire">{M.activerNote}</span></span></label>
                )}
                <button type="submit" className="bouton bouton-secondaire" disabled={!initial.actif && modifie}>{initial.actif ? M.couper : M.activer}</button>
                {!initial.actif && modifie && <p className="caption secondaire marge-nulle">{M.modifie}</p>}
              </form>
            )}
          </section>
        )}
      </div>
      <section className="carte ea-apercu" aria-labelledby="ea-apercu">
        <h2 id="ea-apercu" className="ea-titre">{M.apercu}</h2>
        <p className="caption secondaire marge-nulle">{M.apercuNote}</p>
        <p className="ea-objet">{rendreEmail(e.sujet, EXEMPLE).texte}</p>
        {e.piece !== '' && <p className="caption marge-nulle" data-piece>{M.piece}{'\u00a0'}: {PIECE_EMAIL[e.piece as keyof typeof PIECE_EMAIL]} (PDF)</p>}
        <iframe className="ea-cadre" sandbox="" title={M.apercu} srcDoc={htmlEmail(texte, EXEMPLE.lien_suivi)} />
      </section>
    </div>
  );
}
