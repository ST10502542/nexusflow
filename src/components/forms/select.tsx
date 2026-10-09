import { NativeSelect } from "@/components/forms/native-select";
import { Label } from "@/components/ui/label";

export type SelectOption = { id: string; name: string };

/** Labelled native select (uncontrolled, name = id) with an optional "none" entry and inline error. */
export function Select({
  id,
  label,
  value,
  options,
  none,
  error,
}: {
  id: string;
  label: string;
  value?: string | null;
  options: SelectOption[];
  none?: string;
  error?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        name={id}
        defaultValue={value ?? ""}
        className="block h-10 w-full normal-case"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {none && <option value="">{none}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </NativeSelect>
      {error && (
        <p id={`${id}-error`} className="text-[0.8rem] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
