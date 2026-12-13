import type { JSX } from "react";
import { parseBRL } from "./format";
import { useMonetaryInput } from "../../../hooks/useMonetaryInput";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";

export function centsOf(value: string): number {
  return parseBRL(value);
}

export function MoneyField({ label, value, onChange, placeholder = "0,00" }: Props): JSX.Element {
  const handleChange = useMonetaryInput(value, (formatted) => onChange(formatted));
  return (
    <label className="block">
      <span className="block text-xs text-text-secondary mb-1">{label}</span>
      <input
        value={value}
        onChange={handleChange}
        inputMode="numeric"
        placeholder={placeholder}
        aria-label={label}
        className={INPUT_CLASS}
      />
    </label>
  );
}
