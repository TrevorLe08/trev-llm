import { cn } from "@/lib/utils";

// loading-ui's pulsating-dots, with a CSS animation instead of the motion library it came with
function PulsatingDots({
  className,
  dots = 3,
  ...props
}: React.ComponentProps<"span"> & { dots?: number }) {
  const dotCount = Number.isFinite(dots) ? Math.max(1, Math.floor(dots)) : 3;

  return (
    <>
      <style>{`
        @keyframes loading-ui-pulsating-dots {
          0%,
          100% {
            transform: scale(1);
            opacity: 0.5;
          }

          50% {
            transform: scale(1.5);
            opacity: 1;
          }
        }
      `}</style>
      <span
        role="status"
        className={cn("inline-flex items-center justify-center", className)}
        {...props}
      >
        <span aria-hidden="true" className="inline-flex w-full gap-[16%]">
          {Array.from({ length: dotCount }, (_, index) => (
            <span
              key={index}
              className="inline-block aspect-square grow rounded-full bg-current"
              style={{
                animation:
                  "loading-ui-pulsating-dots var(--duration, 1s) ease-in-out infinite",
                animationDelay: `calc(var(--delay, 0.3s) * ${index})`,
              }}
            />
          ))}
        </span>
        <span className="sr-only">Loading</span>
      </span>
    </>
  );
}

export { PulsatingDots };
