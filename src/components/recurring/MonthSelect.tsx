import type { JSX } from "react";
import { fromMonthInput, monthName, toMonthInput, type MonthYear } from "../../lib/recurring";

interface Props {
  id: string;
  label: string;
  value: MonthYear;
  options: MonthYear[];
  onChange: (month: MonthYear) => void;
}

export function MonthSelect({ id, label, value, options, onChange }: Props): JSX.Element {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-text-secondary mb-1">
        {label}
      </label>
      <select
        id={id}
        value={toMonthInput(value)}
        onChange={(e) => onChange(fromMonthInput(e.target.value))}
        className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary focus:border-accent outline-none"
      >
        {options.map((option) => (
          <option key={toMonthInput(option)} value={toMonthInput(option)}>
            {monthName(option)}
          </option>
        ))}
      </select>
    </div>
  );
}
