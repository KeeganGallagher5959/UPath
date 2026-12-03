export const EVENT_COLOR_OPTIONS = [
  { name: "blueviolet", label: "Blue violet", hex: "#8a2be2" },
  { name: "dodgerblue", label: "Dodger blue", hex: "#1e90ff" },
  { name: "lightseagreen", label: "Light sea green", hex: "#20b2aa" },
  { name: "seagreen", label: "Sea green", hex: "#2e8b57" },
  { name: "gold", label: "Gold", hex: "#ffd700" },
  { name: "darkorange", label: "Dark orange", hex: "#ff8c00" },
  { name: "lightcoral", label: "Light coral", hex: "#f08080" },
  { name: "hotpink", label: "Hot pink", hex: "#ff69b4" },
  { name: "mediumpurple", label: "Medium purple", hex: "#9370db" },
  { name: "slategray", label: "Slate gray", hex: "#708090" },
] as const;

export function getEventColor(name: string | null | undefined) {
  return EVENT_COLOR_OPTIONS.find((option) => option.name === name?.toLowerCase());
}
