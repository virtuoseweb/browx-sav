// Preuves (docs/demo-client.md §3.2) : la mesure figée du rejeu, lue dans le fichier suivi docs/preuves/rejeu-ref20.json. Le fichier est IMPORTÉ, donc
// embarqué dans le build : aucune lecture de disque ni de base à l'exécution, aucun appel d'IA, rien n'est rejoué. Administration seule.
import { EnTete, Marqueur, Section } from '../../../lib/affichage.tsx';
import { exigerAdmin } from '../../../lib/role.ts';
import {
  PHRASE_PORTEE, VERDICTS_PREUVES, compteDe, compteVerdict, familleDuVerdict, mentionFigee, motDeCause, motDuFlux, motDuVerdict, tableauParFlux,
} from '../../../lib/preuves.ts';
import type { RejeuFige } from '../../../lib/preuves.ts';
import figee from '../../../../docs/preuves/rejeu-ref20.json';

export const metadata = { title: 'Preuves · SAV Brow.X' };

const mesure: RejeuFige = figee;
const dollars = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD' });

export default async function Preuves() {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const nMesure = compteDe(mesure, 'mesure');
  const nControle = compteDe(mesure, 'controle');
  const flux = tableauParFlux(mesure);
  return (
    <>
      <EnTete titre="Preuves" phrase={`${mentionFigee(mesure)} ${PHRASE_PORTEE}`} />

      <Section titre="Population" id="preuves-population">
        <dl className="paires-ligne" data-preuves="population">
          <div><dt>Fils de mesure</dt><dd className="nombre">{nMesure}</dd></div>
          <div><dt>Fils de contrôle</dt><dd className="nombre">{nControle}</dd></div>
          <div><dt>Dépense du mois</dt><dd className="nombre">{dollars.format(mesure.cout_mois_usd)}</dd></div>
        </dl>
      </Section>

      <Section titre="Verdicts des fils de mesure" id="preuves-verdicts">
        <div className="tableau-cadre">
          <table className="empilable" data-preuves="verdicts">
            <caption className="masque">Verdicts des {nMesure} fils de mesure</caption>
            <thead><tr><th>Verdict</th><th className="nombre">Fils</th></tr></thead>
            <tbody>
              {VERDICTS_PREUVES.map((v) => (
                <tr key={v.cle} data-verdict={v.cle}>
                  <td data-libelle="Verdict"><Marqueur famille={v.famille}>{v.mot}</Marqueur></td>
                  <td data-libelle="Fils" className="nombre">{compteVerdict(mesure, v.cle)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section titre="Par flux" id="preuves-flux">
        <div className="tableau-cadre">
          <table className="empilable" data-preuves="flux">
            <caption className="masque">Verdicts par flux</caption>
            <thead>
              <tr><th>Flux</th><th className="nombre">Fils</th>{VERDICTS_PREUVES.map((v) => <th key={v.cle} className="nombre">{v.mot}</th>)}</tr>
            </thead>
            <tbody>
              {flux.map((l) => (
                <tr key={l.flux} data-flux={l.flux}>
                  <td data-libelle="Flux">{motDuFlux(l.flux)}</td>
                  <td data-libelle="Fils" className="nombre">{l.total}</td>
                  {VERDICTS_PREUVES.map((v) => <td key={v.cle} data-libelle={v.mot} className="nombre">{l.parVerdict[v.cle] ?? 0}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section titre="Causes" id="preuves-causes">
        <div className="tableau-cadre">
          <table className="empilable" data-preuves="causes">
            <caption className="masque">Causes des verdicts</caption>
            <thead><tr><th>Cause</th><th>Verdict</th><th className="nombre">Fils</th></tr></thead>
            <tbody>
              {[...mesure.causes].sort((a, b) => b.n - a.n).map((c) => (
                <tr key={`${c.verdict}-${c.cause}`}>
                  <td data-libelle="Cause">{motDeCause(c.cause)}</td>
                  <td data-libelle="Verdict"><Marqueur famille={familleDuVerdict(c.verdict)}>{motDuVerdict(c.verdict)}</Marqueur></td>
                  <td data-libelle="Fils" className="nombre">{c.n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
