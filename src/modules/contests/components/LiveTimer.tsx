import { useSecondsUntil } from "@/hooks/useClock";
import { cn } from "@/lib/utils";

interface LiveTimerProps {
  endTime: string;
  className?: string;
}

const WARNING_SECONDS = 10 * 60;

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => part.toString().padStart(2, "0")).join(":");
}

export function LiveTimer({ endTime, className }: LiveTimerProps) {
  const secondsLeft = useSecondsUntil(endTime);
  const isWarning = secondsLeft === null || secondsLeft < WARNING_SECONDS;

  return (
    <div
      className={cn(
        "rounded-lg border px-4 py-2 font-mono text-xl font-bold",
        isWarning
          ? "animate-pulse border-destructive/50 bg-destructive/10 text-destructive"
          : "border-border bg-card text-foreground",
        className,
      )}
    >
      {secondsLeft === null ? "Contest ended" : `${formatDuration(secondsLeft)} remaining`}
    </div>
  );
}
