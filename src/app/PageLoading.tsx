import { ProgressRing } from "@/components/ui/progress-ring";

export function PageLoading() {
  return (
    <div
      role="status"
      className="flex min-h-32 flex-col items-center justify-center gap-3 text-sm text-muted-foreground"
    >
      <ProgressRing label="Loading page" />
      <span>Loading page…</span>
    </div>
  );
}
