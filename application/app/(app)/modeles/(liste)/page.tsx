// Modèles (docs/application.md §2, phase 7, lot L5a) : les 14 modèles écrits par Brow.X (messages T1 à T9, tickets Futurlog F1 à F5), chacun
// avec sa version active (en base, ou le fichier de templates/ quand aucune version n'est enregistrée) et, pour un message, le mode du
// flux qui l'envoie. Un clic ouvre l'historique et l'éditeur. Groupe (liste) : son loading.tsx n'enveloppe pas /modeles/[code].
import Link from 'next/link';
import { base } from '../../../../lib/base.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { EnTete, Marqueur, dateParis, familleMode } from '../../../../lib/affichage.tsx';
import { NOM_MODELE } from '../../../../lib/modeles.ts';
import { estCodeTicket } from '../../../../../core/modeles.ts';
import { FLUX_DU_CODE } from '../../../../../store/db.ts';
import { modelesEffectifs } from '../../../../../store/modeles.ts';
import { reglagesAffiches } from '../../../../../store/reglages.ts';
import '../modeles.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Modèles · SAV Brow.X' };

export default async function Page() {
  const { db } = base();
  const [modeles, reglages] = [await modelesEffectifs(db, DOSSIER_MODELES_APP), await reglagesAffiches(db)];
  return (
    <>
      <EnTete titre="Modèles" phrase="Les textes écrits par Brow.X, envoyés tels quels. Chaque enregistrement crée une version, journalisée ; sans version en base, le fichier du dépôt fait foi." />
      <div className="tableau-cadre">
        <table className="empilable md-liste">
          <caption className="masque">Modèles et version active</caption>
          <thead><tr><th scope="col">Modèle</th><th scope="col">Version active</th><th scope="col">Empreinte</th><th scope="col">Flux et mode</th></tr></thead>
          <tbody>
            {modeles.map((m) => {
              const flux = estCodeTicket(m.code) ? null : FLUX_DU_CODE[m.code] ?? null;
              const mode = flux === null ? null : reglages[`mode_${flux}`]?.effective ?? null;
              return (
                <tr key={m.code} data-modele={m.code} data-source={m.source}>
                  <td data-libelle="Modèle">
                    <Link className="md-lien" href={`/modeles/${m.code}`}><span className="code">{m.code}</span> {NOM_MODELE[m.code]}</Link>
                  </td>
                  <td data-libelle="Version active">
                    {m.version === null
                      ? <Marqueur famille="etat-clos">fichier du dépôt</Marqueur>
                      : <span className="rangee"><Marqueur famille="etat-envoi">{`version ${m.version.rang}`}</Marqueur><span className="caption secondaire">{m.version.auteur}, {dateParis(m.version.creeLe)}</span></span>}
                  </td>
                  <td className="code" data-libelle="Empreinte">{m.empreinte.slice(0, 12)}</td>
                  <td data-libelle="Flux et mode">
                    {flux === null
                      ? <span className="caption secondaire">ticket Futurlog</span>
                      : <Link className="md-lien rangee" href="/reglages"><span className="code">{flux}</span><Marqueur famille={familleMode(mode)}>{mode ?? 'illisible'}</Marqueur></Link>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
