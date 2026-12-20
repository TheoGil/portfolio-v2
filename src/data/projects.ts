import captainGoosebumpsPreview from "../assets/videos/captain-goosbumps-preview.mp4";
import gigaGamePreview from "../assets/videos/giga-game-preview.mp4";
import beaBau2024Preview from "../assets/videos/bea-2024-preview.mp4";
import redBullPreview from "../assets/videos/red-bull-preview.mp4";
import beaBau2023Preview from "../assets/videos/bea-2023-preview.mp4";
import tofuPreview from "../assets/videos/tofu-preview.webm";
import auBonCoinPreview from "../assets/videos/au-bon-coin-preview.mp4";

export interface Project {
  /** Unique, URL-safe. The side panel's id is `panel-<slug>`. */
  slug: string;
  title: string;
  /** Shown under the preview video in the work list. */
  category: string;
  /** Preview video URL (import the file to get it). */
  preview: string;
  /** Side panel key facts, in order. */
  facts?: { label: string; value: string }[];
  /** Side panel description, one string per paragraph. */
  description?: string[];
  /** Side panel call to action links. */
  links?: { label: string; href: string; variant: "primary" | "secondary" }[];
}

export const panelId = (project: Project) => `panel-${project.slug}`;

/** Work list, in display order. */
export const projects: Project[] = [
  {
    slug: "captain-goosebumps",
    title: "Captain Goosebumps",
    category: "Game",
    preview: captainGoosebumpsPreview,
    facts: [
      { label: "Type", value: "Game" },
      { label: "Year", value: "2025" },
      { label: "Agency", value: "EPIC Agency" },
      { label: "Awards", value: "SOTD, FWA" },
    ],
    description: [
      "Play as a skiing goose and give the world its colors back by collecting magical orbs in this self initiated infinite runner WebGL game!",
      "Play as a skiing goose and give the world its colors back by collecting magical orbs in this self initiated infinite runner WebGL game!",
    ],
    links: [
      {
        label: "See live",
        href: "https://goosebumps.epic.net/",
        variant: "primary",
      },
      {
        label: "Read case study",
        href: "https://www.epic.net/en/work/captain-goosebumps/",
        variant: "secondary",
      },
    ],
  },
  {
    slug: "giga-game",
    title: "Giga Game",
    category: "Game",
    preview: gigaGamePreview,
  },
  {
    slug: "bea-bau-2024",
    title: "BEA BAU 2024",
    category: "Physical installation",
    preview: beaBau2024Preview,
  },
  {
    slug: "red-bull-unserious-race",
    title: "Red Bull (Un)serious Race",
    category: "Game",
    preview: redBullPreview,
  },
  {
    slug: "bea-bau-2023",
    title: "BEA BAU 2023",
    category: "Physical installation",
    preview: beaBau2023Preview,
  },
  {
    slug: "tofu-design-studio",
    title: "Tofu Design Studio",
    category: "Website",
    preview: tofuPreview,
  },
  {
    slug: "au-bon-coin",
    title: "Au Bon Coin",
    category: "Game / physical installation",
    preview: auBonCoinPreview,
  },
];
