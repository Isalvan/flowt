import React from 'react';
import { BUILD_HUB_URL } from '../../api/backend';
import { useApiSession } from '../../api/session';

/** Way back to Aether Hub. Lives in the header on every screen size. */
export const BentoMenu: React.FC = () => {
  // The backend's catalog first (API mode), then the build variable; without either there is no link.
  const hubUrl = useApiSession().hubUrl ?? BUILD_HUB_URL;
  if (!hubUrl) return null;
  return (
    <a
      href={hubUrl}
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
