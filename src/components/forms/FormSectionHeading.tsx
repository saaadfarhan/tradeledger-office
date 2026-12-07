export function FormSectionHeading({
  title,
  description,
  className = "col-span-full",
}: {
  title: string;
  description?: string;
  className?: string;
}) {
  return (
    <div className={`border-b pb-2.5 ${className}`}>
      <h3 className="text-lg font-semibold tracking-tight text-foreground">{title}</h3>
      {description && (
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      )}
    </div>
  );
}
