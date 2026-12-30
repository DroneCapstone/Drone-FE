import { useState } from "react";
import { Info, X } from "lucide-react";
import "./project-notice.css";

/** Academic/research-purpose notice shared by all four workspaces. */
export function ProjectNotice() {
  const [isVisible, setIsVisible] = useState(true);

  if (!isVisible) return null;

  return (
    <aside className="project-notice" role="note" aria-label="Project notice">
      <Info className="project-notice__icon" size={18} aria-hidden="true" />
      <p>
        This website is intended for educational and research purposes only and does not represent a commercial product or service.
      </p>
      <button
        type="button"
        className="project-notice__close"
        onClick={() => setIsVisible(false)}
        aria-label="Dismiss project notice"
      >
        <X size={17} aria-hidden="true" />
      </button>
    </aside>
  );
}
