"use client";
import { hash32 } from "@/lib/model";
import { Sun } from "pixelarticons/react/Sun.js";
import { Moon } from "pixelarticons/react/Moon.js";
import { useTheme } from "next-themes";
import { motion } from "motion/react";
import { useId, useRef } from "react";
import { saveThemeCookie } from "@/lib/theme";
import { SPRING_SNAPPY } from "@/lib/motion";
export function Avatar({ address }: { address: string }) {
  const n = hash32(address);
  return (
    <svg className="avatar" viewBox="0 0 8 8" aria-hidden>
      <rect width="8" height="8" fill={"hsl(" + (n % 360) + " 35% 20%)"} />
      {Array.from({ length: 64 }, (_, i) => {
        const x = i % 8,
          y = Math.floor(i / 8);
        return (n >> (4 * y + Math.min(x, 7 - x))) & 1 ? (
          <rect
            key={i}
            x={x}
            y={y}
            width="1"
            height="1"
            fill={"hsl(" + ((n + 40) % 360) + " 95% 73%)"}
          />
        ) : null;
      })}
    </svg>
  );
}
export function ThemeSwitch({ label }: { label: string }) {
  const { setTheme } = useTheme();
  const timer = useRef<number>(undefined);
  return (
    <button
      className="icon"
      title={label}
      aria-label={label}
      onClick={() => {
        const root = document.documentElement;
        const next = root.dataset.theme === "light" ? "dark" : "light";
        root.dataset.themeChanging = "";
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          delete root.dataset.themeChanging;
        }, 300);
        saveThemeCookie(next);
        setTheme(next);
      }}
    >
      <Sun className="day" />
      <Moon className="night" />
    </button>
  );
}
export function Tabs<T extends string>({
  items,
  value,
  set,
  label = (x) => x,
}: {
  items: readonly T[];
  value: T;
  set: (v: T) => void;
  label?: (v: T) => string;
}) {
  const id = useId();
  return (
    <div className="tabs">
      {items.map((x) => (
        <button
          type="button"
          key={x}
          aria-pressed={value === x}
          onClick={() => set(x)}
        >
          {value === x && (
            <motion.span
              className="active"
              layoutId={id}
              transition={SPRING_SNAPPY}
            />
          )}
          <span>{label(x)}</span>
        </button>
      ))}
    </div>
  );
}
export const Flag = ({ country }: { country: string | null }) =>
  country ? (
    <span className={"fi fi-" + country.toLowerCase()} title={country} />
  ) : null;
