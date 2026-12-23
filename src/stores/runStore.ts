/**
 * Run Store - what the UI shows about the run's sectors
 *
 * Only the sector number and the centre-screen banner. The schedule, timers
 * and counters behind them live in game/sectorDirector.ts (module-level, on
 * the game clock); game/sectorRuntime.ts writes here on transitions only - a
 * sector starting, a sector cleared, the banner coming down - never per
 * frame, so the HUD and the banner re-render a handful of times per sector.
 *
 * PATTERN: Zustand store written from outside React via getState().
 */

import { create } from 'zustand';

export type SectorBannerState =
  | { kind: 'none' }
  | { kind: 'start'; sector: number }
  | { kind: 'clear'; sector: number; bonus: number; perfect: boolean };

// One shared "nothing showing" value, so hiding twice is not a state change
const NO_BANNER: SectorBannerState = { kind: 'none' };

interface RunState {
  // State
  sector: number; // Sector being played (during a breather: the one just cleared)
  banner: SectorBannerState;

  // Actions
  startSector: (sector: number) => void;
  clearSector: (sector: number, bonus: number, perfect: boolean) => void;
  hideBanner: () => void;
  resetRunState: () => void;
}

export const useRunStore = create<RunState>((set) => ({
  // Sector 1 before the director's first frame, so the HUD never shows 0
  sector: 1,
  banner: NO_BANNER,

  // A sector begins: the HUD moves on and SECTOR n goes up
  startSector: (sector) => {
    set({ sector, banner: { kind: 'start', sector } });
  },

  // The sector's last invader is gone: SECTOR n CLEAR for the breather
  clearSector: (sector, bonus, perfect) => {
    set({ banner: { kind: 'clear', sector, bonus, perfect } });
  },

  // The SECTOR n banner has had its time
  hideBanner: () => {
    set({ banner: NO_BANNER });
  },

  // Back to sector 1 with nothing showing (called by resetRun)
  resetRunState: () => {
    set({ sector: 1, banner: NO_BANNER });
  },
}));
