export const EASE_PREMIUM = [0.22, 1, 0.36, 1] as const;
export const SPRING_SNAPPY = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 0.8,
} as const;
export const SPRING_SOFT = {
  type: "spring",
  stiffness: 260,
  damping: 28,
} as const;
