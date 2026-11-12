import { cn } from "@/lib/utils";

// loading-ui's bobbing-dots, with a CSS animation instead of the motion library it came with
function BobbingDots({
  className,
  dots = 3,
  ...props
}: React.ComponentProps<"span"> & { dots?: number }) {
  return (
    <>
      <style>{`
        @keyframes loading-ui-bobbing-dots {
          0%,
          100% {
            transform: translateY(-60%);
          }

          50% {
            transform: translateY(60%);
          }
        }
      `}</style>
      <span
        role="status"
        className={cn("inline-flex items-center gap-[12%]", className)}
        {...props}
      >
        {Array.from({ length: dots }, (_, index) => (
          <span
            key={index}
            aria-hidden="true"
            className="inline-block aspect-square grow rounded-full bg-current shadow-sm"
            style={{
              animation:
                "loading-ui-bobbing-dots var(--duration, 1s) ease-in-out infinite",
              animationDelay: `calc(var(--delay, 0.2s) * ${index})`,
            }}
          />
        ))}
        <span className="sr-only">Loading</span>
      </span>
    </>
  );
}

export { BobbingDots };
