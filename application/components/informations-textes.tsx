// Toutes les informations des textes (lib/informations-textes.ts) : composant serveur, affichage seul, rien ne s'écrit ici.
// Avec `code` : ce que ce texte reçoit, puis les autres informations avec la raison. Sans `code` : la liste complète par origine (page Réponses types).
import { ORIGINES, informationsDuTexte, nomDuTexte, raisonAbsente, toutesLesInformations } from '../lib/informations-textes.ts';
import type { Information } from '../lib/informations-textes.ts';
import type { CodeModele } from '../../core/modeles.ts';

const enMajuscule = (t: string): string => t.charAt(0).toLocaleUpperCase('fr-FR') + t.slice(1);

function Ligne({ i, raison, avecTextes }: { i: Information; raison?: string; avecTextes?: boolean }) {
  const textes = i.textes.map(nomDuTexte);
  return (
    <li className="it-ligne" data-information={i.nom} data-origine={i.origine}>
      <span className="rt-variable">{enMajuscule(i.libelle)}</span>
      {i.exemple !== null && <span className="caption secondaire">ex. {i.exemple}</span>}
      {raison !== undefined && <span className="caption it-raison">{raison}</span>}
      {avecTextes === true && textes.length > 0 && (
        <span className="caption secondaire" title={textes.join(' · ')}>
          {textes.length === 1 ? `Dans « ${textes[0]} »` : `Dans ${textes.length} textes : ${textes.slice(0, 3).join(', ')}${textes.length > 3 ? '…' : ''}`}
        </span>
      )}
    </li>
  );
}

function ParOrigine({ liste, code }: { liste: Information[]; code?: CodeModele }) {
  return (
    <>
      {ORIGINES.filter((o) => liste.some((i) => i.origine === o.cle)).map((o) => {
        const du = liste.filter((i) => i.origine === o.cle);
        // Une raison commune au groupe est dite une fois, sous son titre ; sinon chaque ligne porte la sienne.
        const raisons = code === undefined ? [] : [...new Set(du.map((i) => raisonAbsente(i, code)))];
        const commune = raisons.length === 1 ? raisons[0] : undefined;
        const dite = commune !== undefined && !o.phrase.includes(commune.replace(/\.$/, '')) ? ` ${commune}` : '';
        return (
          <div key={o.cle} className="it-groupe" data-groupe={o.cle}>
            <h4 className="it-titre">{o.titre} <span className="secondaire">{du.length}</span></h4>
            <p className="caption secondaire marge-nulle">{o.phrase}{dite}</p>
            <ul className="it-liste">
              {du.map((i) => <Ligne key={i.nom} i={i} raison={code === undefined || commune !== undefined ? undefined : raisonAbsente(i, code)} avecTextes={code === undefined} />)}
            </ul>
          </div>
        );
      })}
    </>
  );
}

// Sous l'éditeur d'un texte : replié par défaut pour garder l'écran simple.
export function InformationsDuTexte({ code }: { code: CodeModele }) {
  const { ici, ailleurs } = informationsDuTexte(code);
  return (
    <details className="it-cadre" data-informations-texte={code}>
      <summary className="rt-etiquette">Toutes les informations possibles ({ici.length + ailleurs.length})</summary>
      <div className="it-groupe" data-groupe="ici">
        <h4 className="it-titre">Dans ce texte <span className="secondaire">{ici.length}</span></h4>
        {ici.length === 0
          ? <p className="caption secondaire marge-nulle">Ce texte ne reçoit aucune information de la commande : il est le même pour toutes les clientes.</p>
          : <ul className="it-liste">{ici.map((i) => <Ligne key={i.nom} i={i} raison={ORIGINES.find((o) => o.cle === i.origine)!.phrase} />)}</ul>}
      </div>
      <p className="caption marge-nulle it-separation">Les autres informations existent pour d’autres textes. Elles ne peuvent pas être ajoutées ici :</p>
      <ParOrigine liste={ailleurs} code={code} />
    </details>
  );
}

// Page Réponses types : toute la liste, repliée.
export function ToutesLesInformations() {
  const toutes = toutesLesInformations();
  return (
    <details className="carte it-cadre" data-informations-toutes="">
      <summary className="rt-etiquette">Toutes les informations utilisables dans les textes ({toutes.length})</summary>
      <p className="caption secondaire marge-nulle">Une information se remplit pour chaque cliente. Chaque texte reçoit seulement celles dont il a besoin : ouvrez un texte pour voir les siennes.</p>
      <ParOrigine liste={toutes} />
    </details>
  );
}
