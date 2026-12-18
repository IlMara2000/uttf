import type { RegistrationConfig } from '@/lib/registrations/model';
export type LabCategory = {
  registration_config?: RegistrationConfig;
  slug: string;
  title: string;
  description: string;
  detailIntro: string;
  tags: string[];
  active: boolean;
  primaryLabel: string;
  primaryUrl: string;
  secondaryLabel: string;
  secondaryUrl: string;
  photos: string[];
  version: number;
};

const defaults = { primaryLabel: "Scopri di più", secondaryLabel: "Voglio partecipare", secondaryUrl: "/labs#iscrizioni", photos: [] as string[], version: 0 };

export const labCategories: LabCategory[] = [
  {
    ...defaults,
    active: true,
    primaryUrl: '/labs/rap-fcktory',
    slug: 'rap-fcktory',
    title: 'RAP_F*CKTORY',
    description: 'Scrittura, flow e prove aperte. Si parte da un foglio e si arriva a una strofa, da soli o in crew.',
    detailIntro: 'Scrivici per sapere quando ci vediamo e come partecipare. Le attività sono aperte a tutti.',
    tags: ['RAP', 'SCRITTURA', 'INCONTRI'],
  },
  {
    ...defaults,
    active: false,
    primaryUrl: '/labs/rastapower',
    slug: 'rastapower',
    title: 'RASTAPOWER',
    description: 'Appuntamenti fuori programma, non un corso fisso. Scrivici per sapere se il prossimo è già in calendario.',
    detailIntro: 'Gli appuntamenti RASTAPOWER si organizzano di volta in volta. Scrivici per sapere se e quando c’è il prossimo.',
    tags: ['INIZIATIVE SPORADICHE', 'RASTAPOWER'],
  },
  {
    ...defaults,
    active: false,
    primaryUrl: '/labs/graffiti',
    slug: 'graffiti',
    title: 'GRAFFITI',
    description: 'Pezzi e prove sui muri quando si organizza. Nessun corso fisso: scrivici per sapere quando si esce.',
    detailIntro: 'Le uscite sui graffiti sono occasionali, non un corso continuativo. Scrivici per sapere quando si organizza la prossima.',
    tags: ['GRAFFITI', 'INIZIATIVE SPORADICHE'],
  },
  {
    ...defaults,
    active: true,
    primaryUrl: '/labs/community-hub',
    slug: 'community-hub',
    title: 'INCONTRARSI',
    description: 'Uno spazio per stare insieme, conoscersi e far partire idee. Non serve essere iscritti a un laboratorio.',
    detailIntro: 'Vuoi conoscere la Factory? Scrivici per fissare un incontro e vedere com’è fatto il posto.',
    tags: ['INCONTRI', 'CONDIVISIONE', 'ROZZANO'],
  },
];

