/**
 * SectorBanner - centre-screen sector announcements
 *
 * - SECTOR 3 when a sector starts (up for SECTORS.introMs)
 * - SECTOR 2 CLEAR when its last invader is gone, with PERFECT +1000 under it
 *   when nothing escaped (up for the breather)
 *
 * What is showing, and for how long, is decided on the game clock by the
 * sector director and published in runStore; this component only draws it.
 * There are no timers here, so a pause can't shorten or stretch a banner.
 * It stays mounted through a pause (hidden by the `paused` class): unmounting
 * would mount a fresh card on resume and play the entrance a second time.
 *
 * PATTERN: HTML overlay over Canvas; pointer-events disabled so it never
 * takes a touch meant for the joystick or FIRE button underneath. Uses the
 * adjust-state-during-render pattern (not an effect), like DamageFlash, to
 * keep the last banner's text on screen while it fades out.
 */

import { useState } from 'react';
import { useRunStore, type SectorBannerState } from '../stores/runStore';

interface SectorBannerProps {
  /** Game is paused: hide the banner and hold its entrance (index.css) */
  paused: boolean;
}

export function SectorBanner({ paused }: SectorBannerProps) {
  const banner = useRunStore((state) => state.banner);
  // The last banner that had something to say. When the store goes back to
  // 'none' this is what fades out (CSS transition on the card).
  const [shown, setShown] = useState<SectorBannerState>(banner);

  // Adjust state during render when a new banner arrives
  if (banner.kind !== 'none' && banner !== shown) {
    setShown(banner);
  }

  const leaving = banner.kind === 'none';

  // The status region is always in the page, empty until there is something
  // to announce: screen readers only speak additions to a region they
  // already know about.
  return (
    <div className={`sector-banner${paused ? ' paused' : ''}`} role="status">
      {shown.kind !== 'none' && (
        // Re-keyed per banner so the entrance animation replays
        <div
          key={`${shown.kind}-${shown.sector}`}
          className={`sector-banner-card ${shown.kind}${leaving ? ' leaving' : ''}`}
        >
          <div className="sector-banner-title">
            SECTOR {shown.sector}
            {shown.kind === 'clear' && ' CLEAR'}
          </div>
          {shown.kind === 'clear' && shown.perfect && (
            <div className="sector-banner-bonus">PERFECT +{shown.bonus}</div>
          )}
        </div>
      )}
    </div>
  );
}
