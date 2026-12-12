import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Plus,
  QrCode,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { createDefaultFeaturesV9 } from '../data/seedData';
import {
  BrandProductCatalogItem,
  buildProductShareUrl,
  mergeBrandProducts,
  slugifyProductTitle,
} from '../utils/brandProductsV9';
import { renderPromoCardPngDataUrl, renderQrToCanvas } from '../utils/qrCanvas';
import { sanitizeHttpUrl, sanitizePlainText } from '../utils/sanitize';
import { SoundFX } from '../utils/soundfx';

export const BrandCollectionView: React.FC = () => {
  const { vault, user, updateVault, setActiveView } = useVault();
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [creatorOpen, setCreatorOpen] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newTagline, setNewTagline] = useState('');
  const [newCategory, setNewCategory] = useState('Original App');
  const [newDesc, setNewDesc] = useState('');
  const [newLiveUrl, setNewLiveUrl] = useState('');
  const [newAccent, setNewAccent] = useState('#00F0FF');

  const [shareProduct, setShareProduct] = useState<BrandProductCatalogItem | null>(null);
  const [copiedMsg, setCopiedMsg] = useState('');
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const customProducts = vault?.featuresV9?.customBrandProducts || [];
  const allProducts = useMemo(() => mergeBrandProducts(customProducts), [customProducts]);
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(allProducts.map((p) => p.category)))],
    [allProducts]
  );

  const visibleProducts = useMemo(
    () => (selectedCategory === 'All' ? allProducts : allProducts.filter((p) => p.category === selectedCategory)),
    [allProducts, selectedCategory]
  );

  useEffect(() => {
    if (!shareProduct || !qrCanvasRef.current) return;
    const url = buildProductShareUrl(shareProduct.slug);
    renderQrToCanvas(qrCanvasRef.current, url, shareProduct.accentHex);
  }, [shareProduct]);

  if (!vault) return null;

  const handleCreateProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = sanitizePlainText(newTitle, 80);
    if (!cleanTitle) return;
    SoundFX.chime();
    const slug = slugifyProductTitle(cleanTitle);
    const created = {
      id: `cbp_${Date.now()}`,
      slug,
      title: cleanTitle,
      tagline: sanitizePlainText(newTagline, 120) || 'Built inside Harun Brand Collection',
      description:
        sanitizePlainText(newDesc, 400) ||
        'Flagship digital creation built with zero-trust quality and clean craft.',
      category: sanitizePlainText(newCategory, 40) || 'Original App',
      liveUrl: sanitizeHttpUrl(newLiveUrl) || '',
      accentHex: newAccent,
      createdAt: new Date().toISOString(),
    };
    updateVault((prev) => {
      const v9 = prev.featuresV9 || createDefaultFeaturesV9();
      return {
        ...prev,
        mirror: { ...prev.mirror, xp: prev.mirror.xp + 20 },
        featuresV9: {
          ...v9,
          customBrandProducts: [created, ...v9.customBrandProducts],
        },
      };
    });
    setNewTitle('');
    setNewTagline('');
    setNewDesc('');
    setNewLiveUrl('');
    setCreatorOpen(false);
  };

  const handleCopyShareLink = async (product: BrandProductCatalogItem) => {
    const shareUrl = buildProductShareUrl(product.slug);
    try {
      await navigator.clipboard.writeText(shareUrl);
      SoundFX.chime();
      setCopiedMsg('Share URL copied to clipboard!');
      window.setTimeout(() => setCopiedMsg(''), 2500);
    } catch {
      setCopiedMsg(shareUrl);
    }
  };

  const handleNativeShare = async (product: BrandProductCatalogItem) => {
    const shareUrl = buildProductShareUrl(product.slug);
    if (navigator.share) {
      try {
        await navigator.share({
          title: product.title,
          text: `${product.tagline} — ${product.description}`,
          url: shareUrl,
        });
      } catch {
        // user dismissed
      }
    } else {
      handleCopyShareLink(product);
    }
  };

  const handleDownloadQrPng = (product: BrandProductCatalogItem) => {
    if (!qrCanvasRef.current) return;
    SoundFX.chime();
    const url = qrCanvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${product.slug}-qr.png`;
    a.click();
  };

  const handleDownloadPromoCard = (product: BrandProductCatalogItem) => {
    SoundFX.chime();
    const shareUrl = buildProductShareUrl(product.slug);
    const dataUrl = renderPromoCardPngDataUrl(product, shareUrl, user?.fullName || 'Harun');
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${product.slug}-promo-card.png`;
    a.click();
  };

  return (
    <div id="v9_brand_collection" className="space-y-6 pb-24">
      <div className="glass-panel rounded-3xl p-6 border border-[#F5B041]/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#F5B041] flex items-center gap-1.5">
            <Layers className="w-4 h-4" /> Flagship Showcase &amp; Share Hub
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
            Harun Brand Collection ({allProducts.length} Creations)
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            Showcase core systems &amp; personal software builds with 1-click deep-link QR codes and glassmorphic Promo Card PNG exports.
          </p>
        </div>
        <button
          type="button"
          id="v9_new_product_btn"
          onClick={() => {
            SoundFX.click();
            setCreatorOpen((o) => !o);
          }}
          className="min-h-[44px] px-5 rounded-2xl bg-gradient-to-r from-[#F5B041] to-[#D97706] text-slate-950 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> {creatorOpen ? 'Close Creator' : 'Add Custom Creation'}
        </button>
      </div>

      {creatorOpen && (
        <form onSubmit={handleCreateProduct} className="glass-panel rounded-2xl p-5 border border-[#00F0FF]/30 space-y-3">
          <h2 className="font-display font-bold text-white text-base">Create Custom Brand Showcase Card</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Product / Project Title"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={newTagline}
              onChange={(e) => setNewTagline(e.target.value)}
              placeholder="Punchy Tagline"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Category (e.g. Web App, AI Tool)"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            <input
              type="url"
              value={newLiveUrl}
              onChange={(e) => setNewLiveUrl(e.target.value)}
              placeholder="Optional Live URL (https://...)"
              className="min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
          </div>
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Describe what problem this creation solves..."
            className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>Accent:</span>
              {['#00F0FF', '#F5B041', '#10B981'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setNewAccent(hex)}
                  className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                    newAccent === hex ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Publish to Collection (+20 XP)
            </button>
          </div>
        </form>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap gap-2">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setSelectedCategory(c)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
              selectedCategory === c ? 'bg-[#F5B041] text-slate-950 font-bold' : 'bg-white/5 text-slate-300'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {/* Product Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleProducts.map((product) => (
          <div
            key={product.id}
            className="glass-panel rounded-2xl p-5 border border-white/15 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-white/8"
                  style={{ color: product.accentHex }}
                >
                  {product.category}
                </span>
                {product.isCustom && (
                  <button
                    type="button"
                    aria-label="Delete custom product"
                    onClick={() => {
                      updateVault((prev) => {
                        const v9 = prev.featuresV9 || createDefaultFeaturesV9();
                        return {
                          ...prev,
                          featuresV9: {
                            ...v9,
                            customBrandProducts: v9.customBrandProducts.filter((p) => p.id !== product.id),
                          },
                        };
                      });
                    }}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <h3 className="font-display text-lg font-extrabold text-white">{product.title}</h3>
              <div className="text-xs font-semibold text-[#F5B041]">{product.tagline}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{product.description}</p>

              <ul className="space-y-1 pt-1">
                {product.highlights.map((h) => (
                  <li key={h} className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: product.accentHex }} />
                    {h}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap gap-2 pt-3 border-t border-white/10">
              {product.targetView && (
                <button
                  type="button"
                  onClick={() => setActiveView(product.targetView!)}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                >
                  Launch Module
                </button>
              )}
              {product.liveUrl && (
                <a
                  href={product.liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-bold text-[#00F0FF] flex items-center justify-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Live Site
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  SoundFX.click();
                  setShareProduct(product);
                  setCopiedMsg('');
                }}
                className="flex-1 min-h-[40px] px-3 rounded-xl text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: product.accentHex }}
              >
                <Share2 className="w-3.5 h-3.5" /> Share / QR
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* 1-Click Share Center Modal */}
      {shareProduct && (
        <div
          id="v9_brand_share_modal"
          role="dialog"
          aria-modal="true"
          aria-label="Brand Product Share Center"
          className="fixed inset-0 z-[115] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg glass-panel rounded-3xl p-6 border border-[#00F0FF]/35 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: shareProduct.accentHex }}>
                  1-Click Share Center
                </div>
                <h2 className="font-display text-xl font-extrabold text-white mt-0.5">{shareProduct.title}</h2>
                <p className="text-xs text-slate-400">{shareProduct.tagline}</p>
              </div>
              <button
                type="button"
                onClick={() => setShareProduct(null)}
                aria-label="Close share dialog"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center p-4 rounded-2xl bg-black/50 border border-white/10 space-y-3">
              <canvas ref={qrCanvasRef} width={220} height={220} className="rounded-xl" />
              <div className="text-[11px] font-mono text-slate-400 break-all text-center">
                {buildProductShareUrl(shareProduct.slug)}
              </div>
            </div>

            {copiedMsg && (
              <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-300 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{copiedMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleCopyShareLink(shareProduct)}
                className="min-h-[44px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-4 h-4" /> Copy Direct Link
              </button>
              <button
                type="button"
                onClick={() => handleNativeShare(shareProduct)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-[#F5B041]" /> System Share Sheet
              </button>
              <button
                type="button"
                onClick={() => handleDownloadQrPng(shareProduct)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-[#00F0FF]" /> Save QR Code PNG
              </button>
              <button
                type="button"
                onClick={() => handleDownloadPromoCard(shareProduct)}
                className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#F5B041] to-[#10B981] text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" /> <Download className="w-3.5 h-3.5" /> Promo Card PNG
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
