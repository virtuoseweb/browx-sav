// Montants Shopify en centimes (jamais en flottants additionnés) : « 245.5 » → 24550 ; forme illisible : null. Partagé par l'application
// (application/lib/business.ts) et le job des ventes (store/ventes-calcul.ts) pour que les deux additionnent de la même façon.
export function enCentimes(montant: string): number | null {
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2})\d*)?$/.exec(montant);
  if (m === null) return null;
  const c = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] === '-' ? -c : c;
}
