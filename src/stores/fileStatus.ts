import { create } from "zustand";

/** Why a paper's PDF can't be opened from its recorded path (3.6). */
export type FileProblem = "missing" | "trashed" | "offline";

export interface RelinkProposal {
  path: string;
  /** Same bytes, or the text HYJI knows from this paper was found in it.
   *  False = only the file name matches; never pre-selected. */
  verified: boolean;
}

interface FileStatusState {
  problems: Record<string, FileProblem>;
  proposals: Record<string, RelinkProposal>;
  searching: boolean;
  /** The last search ran out of time before visiting every folder. */
  truncated: boolean;
  dialogOpen: boolean;
  /** One-line message after an automatic path update. */
  notice: string | null;
  setNotice: (notice: string | null) => void;
  openDialog: () => void;
  closeDialog: () => void;
}

export const useFileStatusStore = create<FileStatusState>((set) => ({
  problems: {},
  proposals: {},
  searching: false,
  truncated: false,
  dialogOpen: false,
  notice: null,
  setNotice: (notice) => set({ notice }),
  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),
}));
