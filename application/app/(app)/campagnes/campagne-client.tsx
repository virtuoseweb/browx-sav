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

// Textes de l'écran en mots de l'équipe (décision de Brow.X du 2026-12-15) : ni « flux », ni « fil », ni « dossier », ni « passage », ni « ticket » ;
// le code technique reste en infobulle ou dans la page de la campagne.
const LANCEMENT: Record<string, string> = {
  accepte: 'Envoi lancé : les messages partent dans les heures d\'envoi, dans la limite prévue.',
  ambigu: 'Lancement incertain : les messages partiront au plus tard au prochain envoi prévu.',
  jeton_absent: 'Lancement impossible pour l\'instant : les messages partiront au prochain envoi prévu.',
  deja_lance: 'Campagne déjà terminée : rien de plus à lancer.',
};
const libelleLancement = (l: string): string => LANCEMENT[l] ?? `Lancement refusé (${l.replace(/^refus_/, '')}) : les messages attendent le prochain envoi prévu.`;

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
    : fin.code === 'cibles_restantes' ? 'Une demande est encore en cours (autre onglet, ou onglet fermé en route) : la campagne reste ouverte ; la reprendre depuis sa page dans deux minutes.'
    : `Fin refusée (${fin.code}).`;
  maj({ ...p });
}

function Barre({ p, id }: { p: Progression; id: number }) {
  const pct = p.total === 0 ? 100 : Math.round((p.faites / p.total) * 100);
  return (
    <div className="cp-progression" data-progression={`${p.faites}/${p.total}`}>
      <div className="cp-barre" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.faites} aria-label="Demandes traitées">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="code marge-nulle">{p.faites} / {p.total} demande{p.total > 1 ? 's' : ''} traitée{p.faites > 1 ? 's' : ''}</p>
      {Object.keys(p.issues).length > 0 && (
        <Issues issues={p.issues} />
      )}
      {p.arret !== null && <p className="cp-alerte" role="alert">Traitement arrêté ({p.arret}). Les demandes restantes se reprennent depuis la page de la campagne.</p>}
      {p.fin !== null && <p className="secondaire marge-nulle" role="status">{p.fin}</p>}
      {(p.arret !== null || p.fin !== null) && <Link href={`/campagnes/${id}`} className="bouton bouton-secondaire">Voir la campagne</Link>}
    </div>
  );
}

export function FormulaireCampagne({ criteres, nombre, raison, envoiManuelActif }: {
  criteres: Record<string, string>; nombre: number; raison: string | null; envoiManuelActif: boolean;
}) {
  const [type, setType] = useState<'message' | 'relance'>('message');
  const [reclamation, setReclamation] = useState(false); // voie B : case gardée sur la campagne à sa création
  const [texte, setTexte] = useState(TEXTE_PREREMPLI); // lot L15 : formule de fin préremplie, modifiable
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [relance, setRelance] = useState<{ id: number; lancement: string } | null>(null);
  const [p, setP] = useState<{ id: number; prog: Progression } | null>(null);
  const effet = type === 'message'
    ? `ce message part à chacune des ${nombre} clientes, dans sa conversation (heures d'envoi et limite comprises)${reclamation ? ', et la réclamation Futurlog de chaque commande s\'ouvre si le colis n\'a pas bougé depuis maintenant' : ''}`
    : `chacune des ${nombre} demandes est relue, la réclamation Futurlog s'ouvre là où les faits la justifient et le message Brow.X qui l'annonce part`;
  const ferme = raison !== null || nombre === 0;
  const bloque = ferme || (type === 'message' && !envoiManuelActif);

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
          Campagne {relance.id} créée. {relance.lancement === 'accepte' ? 'Analyse relancée : chaque demande est relue, les résultats s\'affichent sur la page de la campagne.'
            : relance.lancement === 'jeton_absent' ? 'Lancement impossible pour l\'instant : relancer depuis la page de la campagne.' : `Lancement : ${relance.lancement}.`}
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
      {/* Hors du groupe désactivé : l'envoi manuel coupé ne ferme que « Message de l'équipe », jamais le choix de l'autre type. */}
      <fieldset disabled={ferme || enCours}>
        <div className="cp-types" role="radiogroup" aria-label="Type de campagne">
          <label className="rg-case"><input type="radio" name="type" value="message" checked={type === 'message'} onChange={() => setType('message')} /><span>Message de l&apos;équipe</span></label>
          <label className="rg-case" title="relance"><input type="radio" name="type" value="relance" checked={type === 'relance'} onChange={() => setType('relance')} /><span>Relancer l&apos;analyse</span></label>
        </div>
      </fieldset>
      <fieldset className="rg-fieldset" disabled={bloque || enCours}>
        {type === 'message' && (
          <label className="champ-etiquete">
            <span className="fort">{BALISES_AIDE.libelle}</span>
            <textarea name="texte" className="champ cp-texte" rows={6} maxLength={5000} required value={texte} onChange={(e) => setTexte(e.target.value)} />
            <span className="caption secondaire" data-aide-balises>{BALISES_AIDE.precision}</span>
          </label>
        )}
        {type === 'message' && (
          <label className="rg-case" data-reclamation={reclamation ? 'oui' : 'non'}>
            <input type="checkbox" name="reclamation" value="oui" checked={reclamation} onChange={(e) => setReclamation(e.target.checked)} />
            <span>Ouvrir aussi la réclamation Futurlog de chaque commande</span>
          </label>
        )}
        {type === 'relance' && (
          <p className="secondaire marge-nulle" role="note">
            Relancer l&apos;analyse : chaque demande est relue, la réclamation Futurlog s&apos;ouvre là où les faits la justifient et le message Brow.X qui l&apos;annonce part.
          </p>
        )}
        {type === 'message' && !envoiManuelActif && <p className="secondaire marge-nulle" role="note">L&apos;envoi des messages de l&apos;équipe est coupé dans les <span title="envoi_manuel_actif">réglages</span>.</p>}
        <label className="rg-case">
          <input type="checkbox" name="confirme" value="oui" required />
          <span>Je confirme : {effet}</span>
        </label>
        <button type="submit" className="bouton bouton-principal">{type === 'message' ? `Envoyer à ${nombre} demande${nombre > 1 ? 's' : ''}` : `Relancer ${nombre} demande${nombre > 1 ? 's' : ''}`}</button>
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
        <span className="fort">Texte de la campagne, ressaisi à l&apos;identique</span>
        <textarea name="texte" className="champ cp-texte" rows={6} maxLength={5000} required value={texte} onChange={(e) => setTexte(e.target.value)} />
      </label>
      <button type="submit" className="bouton bouton-principal">Reprendre ({restantes.length} demande{restantes.length > 1 ? 's' : ''})</button>
    </form>
  );
}
