import { useState } from "react";
import { Info, X } from "lucide-react";

export function ProjectNotice() {
  const [isVisible, setIsVisible] = useState(true);

  if (!isVisible) return null;

  return (
    <div
      role="status"
      className="relative z-40 mt-[68px] flex min-h-11 items-center gap-3 border-y border-orange-400/20 bg-orange-950/75 px-5 py-2.5 text-orange-100 backdrop-blur sm:px-6 lg:mt-[76px] lg:px-12"
    >
      <Info
        size={17}
        aria-hidden="true"
        className="shrink-0 text-orange-400"
      />
      <p className="flex-1 text-[11px] leading-5 text-orange-100/90 sm:text-xs">
        This website is intended for educational and research purposes only and does not represent a commercial product or service.
      </p>
      <button
        type="button"
        onClick={() => setIsVisible(false)}
        aria-label="Dismiss project notice"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-orange-200/70 transition hover:bg-orange-400/15 hover:text-white"
      >
        <X size={16} />
      </button>
    </div>
  );
}
