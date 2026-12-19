// Émetteur des documents (FACTURES-1219) : mentions légales publiques de Brow.X Professionnel (page « Mentions légales » du site,
// browxprofessionnel.com/policies/legal-notice, lue le 2026-12-19) et en-tête des modèles Simple Invoice de Brow.X.
export const EMETTEUR = {
  nom: 'Brow.X Professionnel',
  raisonSociale: 'Brow.X Professionnel',
  forme: 'SARL',
  capital: '500 €',
  adresse: ['104 Rue le Tintoret', '34000 Montpellier', 'France'],
  enTete: ['104 Rue le Tintoret / Montpellier 34000 / France', 'browxprofessionnel.com', 'info@browxprofessionnel.com'],
  siren: '988 826 954',
  rcs: 'Montpellier 988 826 954',
  tva: 'FR05988826954',
} as const;
