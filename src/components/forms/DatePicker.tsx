import { Input } from "@/components/ui/input";

export function DatePicker({
  id,
  value,
  onChange,
  disabled,
  required = false,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <Input
      id={id}
      type="date"
      lang="en-GB"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      disabled={disabled}
      required={required}
    />
  );
}
