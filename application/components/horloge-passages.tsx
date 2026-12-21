'use client';
// Horloge des passages (réunion du 21/12) : l'heure de Paris, le dernier passage du service et le prochain, avec le temps qu'il reste. L'équipe
// n'est pas toujours dans le fuseau de Paris : tout est dit à l'heure de Paris. Recalculée chaque minute dans le navigateur (le menu n'est pas
// rendu de nouveau à la navigation) ; un créneau dépassé depuis le chargement compte comme dernier passage.
import { useEffect, useState } from 'react';
import { prochainPassage } from '../../core/route/calendrier.ts';
import { horlogePassages } from '../lib/repere-demande.ts';

export function HorlogePassages({ dernier, chargeLe }: { dernier: string | null; chargeLe: string }) {
  const [maintenant, setMaintenant] = useState(() => new Date(chargeLe));
  useEffect(() => {
    setMaintenant(new Date());
    const t = window.setInterval(() => setMaintenant(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const prevu = prochainPassage(new Date(chargeLe), new Date(0));
  const lu = dernier === null ? null : new Date(dernier);
  const depuisChargement = maintenant.getTime() >= prevu.getTime() && (lu === null || lu.getTime() < prevu.getTime()) ? prevu : lu;
  const h = horlogePassages(maintenant, depuisChargement);
  return (
    <div className="horloge" data-horloge>
      <p className="horloge-ligne"><span className="horloge-heure">{h.maintenant}</span> <span className="caption secondaire">heure de Paris</span></p>
      <p className="horloge-ligne caption">{h.enCours ? <strong>Passage en cours</strong> : <>Dernier passage : {h.dernier ?? 'inconnu'}</>}</p>
      <p className="horloge-ligne caption">Prochain : <strong>{h.prochain}</strong></p>
    </div>
  );
}
