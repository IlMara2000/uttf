import type { TeamMember, TeamIntro } from '../team/team-data';
const artworks = [
  {
    title: "Muro Vivo",
    type: "Urban Canvas",
    image: "/instagram/post1.jpeg",
    description:
      "Segni veloci, materia urbana e identità di quartiere. Un frammento visivo nato a pochi passi da casa.",
    techniques: ["Street Art", "Mixed Media", "Local Roots"],
    tags: ["KM0", "URBAN", "COMMUNITY"],
  },
  {
    title: "Factory Signs",
    type: "Visual Archive",
    image: "/instagram/post2.jpeg",
    description:
      "Tracce, dettagli e simboli raccolti durante i laboratori. Ogni scatto tiene il rumore delle idee nate sul posto.",
    techniques: ["Photography", "Archive", "Composition"],
    tags: ["ARCHIVE", "DETAILS", "UTTF"],
  },
  {
    title: "Linea Locale",
    type: "Handmade Piece",
    image: "/instagram/post3.jpeg",
    description:
      "Mani vicine, materiali accessibili e vista corta: l’arte a km 0 parte da quello che c’è qua.",
    techniques: ["Handmade", "Texture", "Color Study"],
    tags: ["HANDMADE", "LOCAL", "RAW"],
  },
  {
    title: "Sotto La Torre",
    type: "Community Work",
    image: "/instagram/post4.jpeg",
    description:
      "Luogo, memoria e lavoro condiviso. La galleria diventa una mappa di quello che succede sotto la torre.",
    techniques: ["Community Art", "Storytelling", "Visual Map"],
    tags: ["PLACE", "PEOPLE", "MEMORY"],
  },
  {
    title: "Lab Session 01",
    type: "Creative Process",
    image: "/labs/foto1.jpeg",
    description:
      "Scatto dal processo creativo: prove, tentativi, strumenti e intuizioni. Qui la galleria mostra anche quello che arriva prima del risultato.",
    techniques: ["Process", "Workshop", "Experiment"],
    tags: ["LAB", "PROCESS", "SESSION"],
  },
  {
    title: "Lab Session 02",
    type: "Local Experiment",
    image: "/labs/foto2.jpeg",
    description:
      "Esperimento visivo nato in laboratorio, con energia diretta e spirito artigianale. Idee lavorate sul posto, senza giri lunghi.",
    techniques: ["Experiment", "Craft", "Culture"],
    tags: ["LOCAL", "CRAFT", "CULTURE"],
  },
];
export const defaultGalleryMembers: TeamMember[] = artworks.map((art, index) => ({id: `10000000-0000-4000-8000-${String(index+1).padStart(12, '0')}`, name: art.title, role: art.type, image: art.image, description: art.description, skills: art.techniques, tags: art.tags, photo_position: 50, sort_order: index+1, version: 0, link_url: '', link_label: '', archived: false}));
export const defaultGalleryIntro: TeamIntro = {id: 1, title: 'L’arte nasce', subtitle: '', accent: 'qui vicino.', description: 'Opere, foto e lavori in corso fatti in laboratorio o per strada. La vetrina della Factory raccoglie quello che nasce a Rozzano.', version: 0};
