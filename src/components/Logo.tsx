import React, { useEffect } from 'react';
import { SettingsState } from '../types/vault';
import { sanitizeHexColor, sanitizeImageUrl } from '../utils/sanitize';

interface LogoProps {
  settings?: Partial<SettingsState>;
  size?: number;
  showWordmark?: boolean;
}

export const BrandLogo: React.FC<LogoProps> = ({ settings, size = 36, showWordmark = true }) => {
  const primary = sanitizeHexColor(settings?.logoPrimaryColor, '#00F0FF');
  const secondary = sanitizeHexColor(settings?.logoSecondaryColor, '#F5B041');
  const monogram = (settings?.logoMonogram || 'H').slice(0, 2).toUpperCase();
  const preset = settings?.logoPreset || 'prism';
  const customImg = sanitizeImageUrl(settings?.customLogoDataUrl);

  return (
    <div className="flex items-center gap-2 sm:gap-3 min-w-0 max-w-full select-none">
      {customImg ? (
        <img
          src={customImg}
          alt="Brand Crest"
          style={{ width: size, height: size }}
          className="rounded-xl object-cover border border-white/15 shrink-0"
        />
      ) : (
        <svg
          width={size}
          height={size}
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Harun Obsidian Prism Crest"
          className="shrink-0"
        >
          <defs>
            <linearGradient id="crestCyan" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={primary} />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
            <linearGradient id="crestGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={secondary} />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          {/* Outer double-lined hexagonal obsidian shield */}
          <polygon
            points="60,6 108,33 108,87 60,114 12,87 12,33"
            fill="#0A101D"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="2"
          />
          <polygon
            points="60,12 102,36 102,84 60,108 18,84 18,36"
            fill="#06080F"
            stroke={primary}
            strokeOpacity="0.55"
            strokeWidth="1.2"
          />
          {preset === 'prism' && (
            <>
              <polygon points="60,24 34,60 60,96" fill="url(#crestCyan)" fillOpacity="0.22" stroke="url(#crestCyan)" strokeWidth="1.4" />
              <polygon points="60,24 86,60 60,96" fill="url(#crestGold)" fillOpacity="0.22" stroke="url(#crestGold)" strokeWidth="1.4" />
            </>
          )}
          {preset === 'star' && (
            <circle cx="60" cy="60" r="30" stroke="url(#crestGold)" strokeWidth="1.5" strokeDasharray="4 4" fill="rgba(0,240,255,0.08)" />
          )}
          {preset === 'hex' && (
            <polygon points="60,26 89,43 89,77 60,94 31,77 31,43" fill="rgba(245,176,65,0.1)" stroke="url(#crestGold)" strokeWidth="1.5" />
          )}
          {monogram === 'H' ? (
            <>
              <rect x="40" y="38" width="7" height="44" rx="2" fill="url(#crestCyan)" />
              <rect x="73" y="38" width="7" height="44" rx="2" fill="url(#crestGold)" />
              <rect x="47" y="57" width="26" height="6" rx="1.5" fill="#F8FAFC" />
              <path d="M60 48 L62.5 57.5 L72 60 L62.5 62.5 L60 72 L57.5 62.5 L48 60 L57.5 57.5 Z" fill="#FFFFFF" />
            </>
          ) : (
            <text
              x="60"
              y="68"
              textAnchor="middle"
              fill="#F8FAFC"
              fontSize="30"
              fontWeight="800"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {monogram}
            </text>
          )}
        </svg>
      )}
      {showWordmark && (
        <div className="min-w-0 flex-1 overflow-hidden leading-none">
          <div className="font-display text-[clamp(11px,3.2vw,15px)] font-extrabold tracking-[0.12em] text-white whitespace-nowrap truncate">HARUN</div>
          <div className="text-[clamp(8.5px,2.2vw,10px)] font-medium tracking-[0.12em] text-slate-400 whitespace-nowrap truncate">PERSONAL ASSISTANT</div>
        </div>
      )}
    </div>
  );
};

export const DynamicHeadUpdater: React.FC<{ settings: SettingsState }> = ({ settings }) => {
  useEffect(() => {
    document.title = `${settings.siteTitle} — ${settings.siteTagline}`;
    // Update Google Search Console verification tag dynamically if provided
    let gsc = document.querySelector('meta[name="google-site-verification"]') as HTMLMetaElement | null;
    if (settings.googleSiteVerification.trim()) {
      if (!gsc) {
        gsc = document.createElement('meta');
        gsc.name = 'google-site-verification';
        document.head.appendChild(gsc);
      }
      gsc.content = settings.googleSiteVerification.trim();
    } else if (gsc) {
      gsc.remove();
    }

    // Dynamic SVG Favicon
    const primary = sanitizeHexColor(settings.logoPrimaryColor, '#00F0FF');
    const secondary = sanitizeHexColor(settings.logoSecondaryColor, '#F5B041');
    const safeCustom = sanitizeImageUrl(settings.customLogoDataUrl);
    const svgIcon = safeCustom
      ? safeCustom
      : `data:image/svg+xml,${encodeURIComponent(
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="26" fill="#06080F"/><polygon points="60,8 108,34 108,86 60,112 12,86 12,34" fill="#0A101D" stroke="${primary}" stroke-width="3"/><rect x="40" y="38" width="8" height="44" rx="2" fill="${primary}"/><rect x="72" y="38" width="8" height="44" rx="2" fill="${secondary}"/><rect x="48" y="57" width="24" height="6" fill="#FFF"/></svg>`
        )}`;

    const iconLink = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
    if (iconLink) {
      iconLink.href = svgIcon;
    }
  }, [settings]);

  return null;
};
