import { useEffect } from "react";
import { useFileStatusStore } from "../../stores/fileStatus";

/** One-line message after HYJI followed moved files by itself. */
export function FileNotice() {
  const notice = useFileStatusStore((s) => s.notice);
  const setNotice = useFileStatusStore((s) => s.setNotice);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);
  if (!notice) return null;
  return (
    <div
      role="status"
      onClick={() => setNotice(null)}
      className="fixed bottom-4 right-4 z-[90] px-3 py-2 rounded-card bg-bg-secondary border border-border text-small text-text-primary cursor-pointer"
    >
      {notice}
    </div>
  );
}
