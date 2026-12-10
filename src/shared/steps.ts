export interface SchouwStepConfig {
  key: string;
  order: number;
  title: string;
  shortLabel: string;
  instruction: string;
  hint: string;
  captureVideo?: boolean;
  videoMaxSeconds?: number;
  aiCriteria: string;
}

export const JOB_TYPES = [
  'Tuinrenovatie',
  'Bestrating & terras',
  'Schutting & erfafscheiding',
  'Gazon & beplanting',
  'Overig / onderhoud',
] as const;

/**
 * Configureerbare schouw-stappen voor versie 1.
 * Later uit te breiden naar presets per klustype via getStepsForJobType(jobType).
 */
export const DEFAULT_SCHOUW_STEPS: readonly SchouwStepConfig[] = [
  {
    key: 'toegang',
    order: 1,
    title: 'Toegang & Poort',
    shortLabel: 'Toegang',
    instruction: 'Loop naar de poort of doorgang naar de tuin en breng het hele pad en de doorgang in beeld.',
    hint: 'Belangrijk om te zien of er een kruiwagen of minigraver doorheen past.',
    aiCriteria:
      'Controleer of een doorgang, tuinpoort, steeg, garage-doorgang of toegangspad naar de tuin duidelijk, scherp en volledig genoeg in beeld is om de doorgang te beoordelen.',
  },
  {
    key: 'overzicht',
    order: 2,
    title: 'Totaaloverzicht',
    shortLabel: 'Overzicht',
    instruction: 'Ga achterin de tuin staan en draai rustig van links naar rechts richting het huis.',
    hint: 'We maken hierbij automatisch een korte overzichtsclip van max. 12 seconden.',
    captureVideo: true,
    videoMaxSeconds: 12,
    aiCriteria:
      'Controleer of een breed overzicht van de tuin (gazon, terras, erfafscheiding en/of woningzijde) scherp en voldoende verlicht in beeld is.',
  },
  {
    key: 'sloopwerk',
    order: 3,
    title: 'Bestaande staat & Sloopwerk',
    shortLabel: 'Sloopwerk',
    instruction: 'Laat oude tegels, beplanting, schutting of bomen zien die weg moeten of aangepakt worden.',
    hint: 'Kom niet te dichtbij: zorg dat het hele vlak of object herkenbaar is.',
    aiCriteria:
      'Controleer of bestaande tuinonderdelen zoals bestrating, tegels, borders, struiken, bomen of schutting duidelijk en scherp te zien zijn.',
  },
  {
    key: 'gevel',
    order: 4,
    title: 'Achtergevel & Details',
    shortLabel: 'Gevel',
    instruction: 'Loop naar de achtergevel: laat de deur, drempel, eventuele afvoerputjes en hoogteverschillen zien.',
    hint: 'Richt iets omlaag zodat de aansluiting tussen bestrating en gevel zichtbaar is.',
    aiCriteria:
      'Controleer of de gevel van de woning, achterdeur/schuifpui, drempel, aansluiting op het terras/grond of afvoer duidelijk in beeld is.',
  },
];

export function getStepsForJobType(_jobType: string): readonly SchouwStepConfig[] {
  // Voor V1 gebruiken we de vaste 4 stappen voor elk klustype.
  return DEFAULT_SCHOUW_STEPS;
}
