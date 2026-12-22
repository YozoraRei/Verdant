/**
 * Background music tracks served from public/assets/audio/.
 * Keep src paths aligned with the exact filenames in that directory.
 */
export const MUSIC_TRACKS = [
  { id: "morning-high-grass", name: "Morning in the High Grass", src: "/assets/audio/Morning_in_the_High_Grass.mp3" },
  { id: "afternoon-orchard", name: "Afternoon in the Orchard", src: "/assets/audio/Afternoon_in_the_Orchard.mp3" },
  { id: "orchard-after-dark", name: "Orchard After Dark", src: "/assets/audio/Orchard_After_Dark.mp3" },
] as const;
