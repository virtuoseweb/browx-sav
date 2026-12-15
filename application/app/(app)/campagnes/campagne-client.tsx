'use client';
// Campagnes SAV (lot L9) : formulaire de création et progression, côté navigateur. Le texte d'une campagne `message` ne vit que dans l'état du
// formulaire le temps du traitement : chaque cible est une Server Action (traiterCible), appelée en boucle, jamais une action longue de 50 appels
// Gmail. Le serveur revérifie tout (droits, empreinte du texte, prise de la cible) ; ici, seulement l'enchaînement et l'affichage.
import Link from 'next/link';
import { useState } from 'react';
import { creer, terminer, traiterCible } from './commandes-campagne.ts';
import { TEXTE_PREREMPLI } from '../../../lib/libelles.ts';
import { Issues } from './issues.tsx';
import { BALISES_AIDE, refusCreation } from '../../../lib/vocabulaire-campagnes.ts';

interface Progression { faites: number; total: number; issues: Record<string, number>; arret: string | null; fin: string | null }

const LANCEMENT: Record<string, string> = {
  accepte: 'Passage lancé : les messages partent dans la fenêtre d\'envoi, au plus le plafond par passage.',
  ambigu: 'Lancement incertain (GitHub n\'a pas répondu) : les messages partiront au plus tard au prochain passage planifié.',
  jeton_absent: 'Aucun jeton de déclenchement : les messages partiront au prochain passage planifié.',
  deja_lance: 'Campagne déjà terminée : aucun nouveau passage.',
};
const libelleLancement = (l: string): string => LANCEMENT[l] ?? `Lancement refusé par GitHub (${l.replace(/^refus_/, '')}) : les messages attendent le prochain passage planifié.`;

// Les cibles une à une, puis UN passage `manuels`. Un refus passager (arrêt, envoi manuel coupé, Gmail indisponible) arrête la boucle : la cible
// reste à traiter, la campagne se reprend depuis sa page.
async function traiter(id: number, cibles: string[], texte: string, maj: (p: Progression) => void): Promise<void> {
  const p: Progression = { faites: 0, total: cibles.length, issues: {}, arret: null, fin: null };
  maj({ ...p });
  for (const fil of cibles) {
    const r = await traiterCible(id, fil, texte);
    if (!r.ok && (r.code === 'interrompue' || r.code === 'connexion' || r.code === 'texte_different' || r.code === 'campagne_terminee' || r.code === 'reserve_admin')) {
      p.arret = 'passager' in r && r.passager ? r.passager : r.code;
      maj({ ...p });
      return;
    }
    const issue = r.ok ? r.issue.replace(/:.*$/, '') : r.code;
    p.issues[issue] = (p.issues[issue] ?? 0) + 1;
    p.faites++;
    maj({ ...p });
  }
  const fin = await terminer(id);
  p.fin = fin.ok ? libelleLancement(fin.lancement)
    : fin.code === 'cibles_restantes' ? 'Une cible est encore en cours (autre onglet, ou onglet fermé en route) : la campagne reste ouverte ; la reprendre depuis sa page dans deux minutes.'
    : `Fin refusée (${fin.code}).`;
  maj({ ...p });
}

function Barre({ p, id }: { p: Progression; id: number }) {
  const pct = p.total === 0 ? 100 : Math.round((p.faites / p.total) * 100);
  return (
    <div className="cp-progression" data-progression={`${p.faites}/${p.total}`}>
      <div className="cp-barre" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.faites} aria-label="Cibles traitées">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="code marge-nulle">{p.faites} / {p.total} cible{p.total > 1 ? 's' : ''} traitée{p.faites > 1 ? 's' : ''}</p>
      {Object.keys(p.issues).length > 0 && (
        <Issues issues={p.issues} />
      )}
      {p.arret !== null && <p className="cp-alerte" role="alert">Traitement arrêté ({p.arret}). Les cibles restantes se reprennent depuis la page de la campagne.</p>}
      {p.fin !== null && <p className="secondaire marge-nulle" role="status">{p.fin}</p>}
      {(p.arret !== null || p.fin !== null) && <Link href={`/campagnes/${id}`} className="bouton bouton-secondaire">Voir la campagne</Link>}
    </div>
  );
}

export function FormulaireCampagne({ criteres, nombre, raison, envoiManuelActif }: {
  criteres: Record<string, string>; nombre: number; raison: string | null; envoiManuelActif: boolean;
}) {
  const [type, setType] = useState<'message' | 'relance'>('message');
  const [texte, setTexte] = useState(TEXTE_PREREMPLI); // lot L15 : formule de fin préremplie, modifiable
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [relance, setRelance] = useState<{ id: number; lancement: string } | null>(null);
  const [p, setP] = useState<{ id: number; prog: Progression } | null>(null);
  const effet = type === 'message'
    ? `ce message part dans le fil de chacun des ${nombre} dossiers (brouillon marqué, envoyé par le passage, fenêtre d'envoi et plafond compris)`
    : `le service redécide le fil de chacun des ${nombre} dossiers maintenant, dans le mode en vigueur`;
  const bloque = raison !== null || nombre === 0 || (type === 'message' && !envoiManuelActif);

  async function envoyer(f: FormData) {
    setEnCours(true);
    setRefus(null);
    const r = await creer(f);
    if (!r.ok) {
      setRefus(r.code);
      setEnCours(false);
      return;
    }
    if (r.type === 'relance') {
      setRelance({ id: r.id, lancement: r.lancement });
      return;
    }
    const t = texte;
    await traiter(r.id, r.cibles, t, (prog) => setP({ id: r.id, prog }));
  }

  if (relance !== null) {
    return (
      <div className="cp-progression" data-campagne={relance.id}>
        <p className="secondaire marge-nulle" role="status">
          Campagne {relance.id} créée. {relance.lancement === 'accepte' ? 'Passage `campagne` lancé : chaque fil sera redécidé, les issues s\'affichent sur la page de la campagne.'
            : relance.lancement === 'jeton_absent' ? 'Aucun jeton de déclenchement : relancer le passage depuis la page de la campagne une fois le jeton posé.' : `Lancement : ${relance.lancement}.`}
        </p>
        <Link href={`/campagnes/${relance.id}`} className="bouton bouton-secondaire">Voir la campagne</Link>
      </div>
    );
  }
  if (p !== null) return <Barre p={p.prog} id={p.id} />;

  return (
    <form action={envoyer} className="formulaire carte" data-formulaire-campagne={bloque ? 'desactive' : 'actif'}>
      {Object.entries(criteres).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="nombre" value={nombre} />
      <fieldset className="rg-fieldset" disabled={bloque || enCours}>
        <div className="cp-types" role="radiogroup" aria-label="Type de campagne">
          <label className="rg-case"><input type="radio" name="type" value="message" checked={type === 'message'} onChange={() => setType('message')} /><span>Message de l&apos;équipe</span></label>
          <label className="rg-case"><input type="radio" name="type" value="relance" checked={type === 'relance'} onChange={() => setType('relance')} /><span>Relance du flux</span></label>
        </div>
        {type === 'message' && (
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">{BALISES_AIDE.libelle}</span>
            <textarea name="texte" className="champ cp-texte" rows={6} maxLength={5000} required value={texte} onChange={(e) => setTexte(e.target.value)} />
            <span className="secondaire" data-aide-balises>{BALISES_AIDE.precision}</span>
          </label>
        )}
        {type === 'message' && !envoiManuelActif && <p className="secondaire marge-nulle" role="note">L&apos;envoi manuel est coupé (réglage <span title="envoi_manuel_actif">« Envoi manuel depuis les dossiers »</span>).</p>}
        <label className="rg-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>Je confirme : {effet}</span>
        </label>
        <button type="submit" className="bouton bouton-principal">{type === 'message' ? `Envoyer à ${nombre} dossiers` : `Relancer ${nombre} dossiers`}</button>
      </fieldset>
      {raison !== null && <p className="secondaire marge-nulle" role="note">{raison}</p>}
      {refus !== null && <p className="cp-alerte" role="alert">Refusé : {refusCreation(refus)}</p>}
    </form>
  );
}

// Reprise d'une campagne `message` interrompue : le texte est ressaisi (vérifié contre l'empreinte par le serveur), puis les cibles restantes.
export function ReprendreCampagne({ id, restantes }: { id: number; restantes: string[] }) {
  const [texte, setTexte] = useState('');
  const [p, setP] = useState<Progression | null>(null);
  if (p !== null) return <Barre p={p} id={id} />;
  return (
    <form action={() => traiter(id, restantes, texte, setP)} className="formulaire carte" data-reprise={id}>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Texte de la campagne, ressaisi à l&apos;identique</span>
        <textarea name="texte" className="champ cp-texte" rows={6} maxLength={5000} required value={texte} onChange={(e) => setTexte(e.target.value)} />
      </label>
      <button type="submit" className="bouton bouton-principal">Reprendre ({restantes.length} cible{restantes.length > 1 ? 's' : ''})</button>
    </form>
  );
}
