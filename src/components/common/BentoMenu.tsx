import React from 'react';
import { AETHER_HUB_URL } from '../../api/backend';

/** Way back to Aether Hub. Lives in the header on every screen size. */
export const BentoMenu: React.FC = () => {
  return (
    <a
      href={AETHER_HUB_URL}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors duration-150 hover:bg-surface-2"
      title="Ir a Aether Hub"
      aria-label="Ir a Aether Hub"
    >
      {/* Drawn for light backgrounds: in the dark theme its lightness is flipped and the hue turned back, so the star goes light and the ring stays blue. */}
      <img
        src="/aether.png"
        alt=""
        className="h-6 w-6 object-contain dark:[filter:invert(1)_hue-rotate(180deg)]"
      />
    </a>
  );
};
