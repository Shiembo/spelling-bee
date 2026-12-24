export const MAX_PLAYERS = 32;
export const MIN_ROUNDS = 3;
export const MAX_ROUNDS = 12;
export const DEFAULT_ROUNDS = 8;
export const NICKNAME_MAX = 16;
export const ANSWER_MAX = 40;
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 5;

export const CATEGORIES = [
  { id: "all", label: "All categories" },
  { id: "animals", label: "Animals" },
  { id: "fruitveg", label: "Fruit and vegetables" },
  { id: "food", label: "Food" },
  { id: "places", label: "Countries and cities" },
  { id: "sport", label: "Sport" },
  { id: "science", label: "Science" },
  { id: "space", label: "Space" },
  { id: "nature", label: "Nature" },
  { id: "home", label: "The home" },
  { id: "jobs", label: "Jobs" },
  { id: "music", label: "Music" },
  { id: "christmas", label: "Christmas" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];
export type Difficulty = "easy" | "medium" | "hard";

export const DIFFICULTIES: { id: Difficulty; label: string; hint: string }[] = [
  { id: "easy", label: "Easy", hint: "About ages 7 to 9" },
  { id: "medium", label: "Medium", hint: "Family mix" },
  { id: "hard", label: "Hard", hint: "Adults welcome to struggle" },
];
