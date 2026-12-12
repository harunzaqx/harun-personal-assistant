import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Compass, Download, ExternalLink, HelpCircle, Quote, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { useVault } from '../context/VaultContext';
import { BUILTIN_QUOTES } from '../data/seedData';
import { QuoteItem } from '../types/vault';
import { SoundFX } from '../utils/soundfx';
import { fetchWithTimeout, isJsonResponse, safeStorageGet, safeStorageSet } from '../utils/safeWeb';

interface FeedArticle {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  category: string;
  publishedAt: string;
}

export const DiscoveryView: React.FC = () => {
  const { vault, updateVault } = useVault();
  const [tab, setTab] = useState<'foryou' | 'quotes' | 'questions'>('foryou');

  // FOR YOU STATE
  const [feedQuery, setFeedQuery] = useState('software engineering scholarship study');
  const [feedTopic, setFeedTopic] = useState<'all' | 'tech' | 'ethiopia' | 'study' | 'finance'>('all');
  const [articles, setArticles] = useState<FeedArticle[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<FeedArticle | null>(null);

  // QUOTES STATE
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quoteLang, setQuoteLang] = useState<'all' | 'am' | 'om' | 'en'>('all');
  const [liveQuotes, setLiveQuotes] = useState<QuoteItem[]>([]);
  const [newQText, setNewQText] = useState('');
  const [newQAuthor, setNewQAuthor] = useState('');
  const [newQLang, setNewQLang] = useState<'en' | 'am' | 'om'>('am');

  // LIFE QUESTIONS STATE
  const [lqCat, setLqCat] = useState<string>('All');
  const [answerMap, setAnswerMap] = useState<Record<string, string>>({});
  const [reanswerDays, setReanswerDays] = useState<Record<string, number>>({});
  const [dilemmaInput, setDilemmaInput] = useState('');
  const [dilemmaAnalysis, setDilemmaAnalysis] = useState('');

  const fetchFeed = async (q = feedQuery, topic = feedTopic) => {
    if (vault?.settings.performanceMode === 'low-data') return;
    setFeedLoading(true);
    try {
      const res = await fetchWithTimeout(`/api/feed/for-you?q=${encodeURIComponent(q)}&topic=${encodeURIComponent(topic)}`, {
        timeoutMs: 8500,
      });
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as { items: FeedArticle[] };
        setArticles(data.items || []);
        safeStorageSet('cached_foryou_feed', JSON.stringify(data.items || []));
        return;
      }
    } catch {
      // fall through to cache
    } finally {
      setFeedLoading(false);
    }
    const cached = safeStorageGet('cached_foryou_feed');
    if (cached) {
      try {
        setArticles(JSON.parse(cached) as FeedArticle[]);
      } catch {
        // ignore corrupted cache
      }
    }
  };

  const refreshLiveQuotes = async () => {
    SoundFX.click();
    try {
      const res = await fetchWithTimeout('/api/quotes/live', { timeoutMs: 8000 });
      if (res.ok && isJsonResponse(res)) {
        const data = (await res.json()) as { quotes: QuoteItem[] };
        setLiveQuotes(data.quotes || []);
      }
    } catch {
      // offline
    }
  };

  useEffect(() => {
    fetchFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!vault) return null;

  const allQuotes: QuoteItem[] = [...vault.customQuotes, ...BUILTIN_QUOTES, ...liveQuotes];
  const filteredQuotes = allQuotes.filter((q) => {
    const langOk = quoteLang === 'all' || q.lang === quoteLang;
    const textOk =
      !quoteSearch.trim() ||
      q.text.toLowerCase().includes(quoteSearch.toLowerCase()) ||
      q.author.toLowerCase().includes(quoteSearch.toLowerCase());
    return langOk && textOk;
  });

  // Daily rotating quote deterministic by day-of-year
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  const dailyQuote = allQuotes[dayOfYear % allQuotes.length];

  const downloadQuoteCardPNG = (q: QuoteItem) => {
    SoundFX.chime();
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#06080F';
    ctx.fillRect(0, 0, 1080, 640);
    const grad = ctx.createLinearGradient(0, 0, 1080, 640);
    grad.addColorStop(0, 'rgba(0,240,255,0.16)');
    grad.addColorStop(1, 'rgba(245,176,65,0.16)');
    ctx.fillStyle = grad;
    ctx.fillRect(48, 48, 984, 544);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, 984, 544);

    ctx.fillStyle = '#00F0FF';
    ctx.font = 'bold 22px Plus Jakarta Sans';
    ctx.fillText('HARUN PERSONAL ASSISTANT · WISDOM SANCTUARY', 96, 118);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px Plus Jakarta Sans';
    const words = q.text.split(' ');
    let line = '';
    let y = 230;
    for (const w of words) {
      const test = line + w + ' ';
      if (ctx.measureText(test).width > 880) {
        ctx.fillText(line, 96, y);
        line = w + ' ';
        y += 50;
      } else {
        line = test;
      }
    }
    ctx.fillText(line, 96, y);

    ctx.fillStyle = '#F5B041';
    ctx.font = '600 24px Plus Jakarta Sans';
    ctx.fillText(`— ${q.author}`, 96, 520);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `harun-quote-${q.id}.png`;
    a.click();
  };

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Discovery, Quotes & Deep Life Questions</h1>
          <p className="text-sm text-slate-400">Live searchable “For You” intelligence, 120+ trilingual quotes (EN / አማርኛ / Afaan Oromo) & self-discovery.</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'foryou', label: 'For You Live Feed', icon: Compass },
          { id: 'quotes', label: `Quotes Sanctuary (${allQuotes.length})`, icon: Quote },
          { id: 'questions', label: 'Life Questions (Only About Me)', icon: HelpCircle },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { SoundFX.click(); setTab(t.id as typeof tab); }}
              className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                tab === t.id ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: FOR YOU */}
      {tab === 'foryou' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchFeed(feedQuery, feedTopic);
            }}
            className="glass-panel rounded-2xl p-3 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="auth-input-row flex-1 min-w-0 !px-3.5 !min-h-[44px]">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={feedQuery}
                onChange={(e) => setFeedQuery(e.target.value)}
                placeholder="Search live tech, Ethiopia news, scholarships, study science..."
                className="auth-input !text-sm !py-2"
              />
            </div>
            <button
              type="submit"
              disabled={feedLoading}
              className="min-h-[44px] px-5 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              {feedLoading ? 'Refreshing...' : 'Search Live Feed'}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {(['all', 'tech', 'ethiopia', 'study', 'finance'] as const).map((tp) => (
              <button
                key={tp}
                type="button"
                onClick={() => { setFeedTopic(tp); fetchFeed(feedQuery, tp); }}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                  feedTopic === tp ? 'bg-[#F5B041] text-slate-950' : 'bg-white/5 text-slate-300'
                }`}
              >
                {tp === 'ethiopia' ? 'Ethiopia & East Africa' : tp}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {articles.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => { SoundFX.click(); setSelectedArticle(art); }}
                className="glass-panel rounded-2xl p-4 text-left tactile-card space-y-2"
              >
                <div className="text-[11px] text-[#00F0FF] font-semibold">
                  {art.source} · {art.category}
                </div>
                <h3 className="font-display font-bold text-white text-sm">{art.title}</h3>
                <p className="text-xs text-slate-300 line-clamp-2">{art.summary}</p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: QUOTES SANCTUARY */}
      {tab === 'quotes' && (
        <div className="space-y-5">
          {dailyQuote && (
            <div className="glass-panel rounded-3xl p-6 border border-[#F5B041]/40 bg-gradient-to-r from-[#F5B041]/10 to-[#00F0FF]/10 space-y-2">
              <div className="text-xs font-semibold text-[#F5B041]">Daily Rotating Wisdom</div>
              <p className="font-display text-lg sm:text-xl font-bold text-white leading-relaxed">“{dailyQuote.text}”</p>
              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-slate-300">— {dailyQuote.author}</span>
                <button
                  type="button"
                  onClick={() => downloadQuoteCardPNG(dailyQuote)}
                  className="min-h-[38px] px-3.5 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#00F0FF]" /> Save Card PNG
                </button>
              </div>
            </div>
          )}

          <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={quoteSearch}
              onChange={(e) => setQuoteSearch(e.target.value)}
              placeholder="Search quotes by keyword or author (English, አማርኛ, Afaan Oromo)..."
              className="flex-1 min-w-[200px] min-h-[42px] px-3.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
            />
            {(['all', 'am', 'om', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setQuoteLang(l)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  quoteLang === l ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                }`}
              >
                {l === 'all' ? 'All' : l === 'am' ? 'አማርኛ' : l === 'om' ? 'Afaan Oromo' : 'English'}
              </button>
            ))}
            <button
              type="button"
              onClick={refreshLiveQuotes}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#F5B041]/20 text-[#F5B041] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Live
            </button>
          </div>

          <div className="glass-panel rounded-2xl p-4 flex flex-wrap gap-2">
            <select value={newQLang} onChange={(e) => setNewQLang(e.target.value as 'en' | 'am' | 'om')} className="min-h-[40px] px-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white">
              <option value="am">አማርኛ</option>
              <option value="om">Afaan Oromo</option>
              <option value="en">English</option>
            </select>
            <input type="text" value={newQText} onChange={(e) => setNewQText(e.target.value)} placeholder="Add your own quote or proverb..." className="flex-1 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <input type="text" value={newQAuthor} onChange={(e) => setNewQAuthor(e.target.value)} placeholder="Author" className="w-32 min-h-[40px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white" />
            <button
              type="button"
              onClick={() => {
                if (!newQText.trim()) return;
                updateVault((p) => ({
                  ...p,
                  customQuotes: [{ id: `cq_${Date.now()}`, text: newQText.trim(), author: newQAuthor.trim() || 'Personal Note', lang: newQLang, isCustom: true }, ...p.customQuotes],
                }));
                setNewQText('');
              }}
              className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
            >
              Save Quote
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredQuotes.slice(0, 48).map((q) => (
              <div key={q.id} className="glass-panel rounded-2xl p-4 flex flex-col justify-between gap-3">
                <p className="text-sm text-white leading-relaxed">“{q.text}”</p>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>— {q.author}</span>
                  <button type="button" onClick={() => downloadQuoteCardPNG(q)} className="text-[#00F0FF] hover:underline cursor-pointer">
                    Download PNG
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: LIFE QUESTIONS (ONLY ABOUT ME) */}
      {tab === 'questions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5">
            {['All', 'Identity & Truth', 'Fear & Shadow', 'Ambition & Destiny', 'Honoring Mother & Family'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setLqCat(c)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  lqCat === c ? 'bg-[#00F0FF] text-slate-950' : 'bg-white/5 text-slate-300'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="space-y-4">
            {vault.lifeQuestions
              .filter((lq) => lqCat === 'All' || lq.category === lqCat)
              .map((lq) => (
                <div key={lq.id} className="glass-panel rounded-2xl p-5 space-y-3">
                  <div className="text-xs font-semibold text-[#F5B041]">{lq.category}</div>
                  <h3 className="font-display font-bold text-white text-base">{lq.question}</h3>
                  <textarea
                    rows={2}
                    value={answerMap[lq.id] || ''}
                    onChange={(e) => setAnswerMap((p) => ({ ...p, [lq.id]: e.target.value }))}
                    placeholder="Write your honest reflection (AES-256 encrypted)..."
                    className="w-full p-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      value={reanswerDays[lq.id] || 30}
                      onChange={(e) => setReanswerDays((p) => ({ ...p, [lq.id]: Number(e.target.value) }))}
                      className="min-h-[38px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-slate-300"
                    >
                      <option value={30}>Re-answer Time Capsule: 30 Days</option>
                      <option value={90}>Re-answer Time Capsule: 90 Days</option>
                      <option value={365}>Re-answer Time Capsule: 365 Days</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const ans = answerMap[lq.id]?.trim();
                        if (!ans) return;
                        SoundFX.chime();
                        updateVault((prev) => ({
                          ...prev,
                          lifeQuestions: prev.lifeQuestions.map((item) =>
                            item.id === lq.id
                              ? {
                                  ...item,
                                  answers: [
                                    { id: `ans_${Date.now()}`, text: ans, date: new Date().toISOString().slice(0, 10), unlockAfterDays: reanswerDays[lq.id] || 30 },
                                    ...item.answers,
                                  ],
                                }
                              : item
                          ),
                        }));
                        setAnswerMap((p) => ({ ...p, [lq.id]: '' }));
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Seal Encrypted Answer
                    </button>
                  </div>
                  {lq.answers.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      {lq.answers.map((a) => (
                        <div key={a.id} className="p-2.5 rounded-xl bg-black/35 text-xs text-slate-200">
                          <span className="text-[#00F0FF] font-mono">[{a.date} · {a.unlockAfterDays}d capsule]</span> {a.text}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>

          {/* Strategic Dilemma Trainer */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display font-bold text-white text-sm flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#00F0FF]" /> Strategic Dilemma Trainer
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={dilemmaInput}
                onChange={(e) => setDilemmaInput(e.target.value)}
                placeholder="Describe a tough personal or academic decision..."
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-black/50 border border-white/15 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!dilemmaInput.trim()) return;
                  setDilemmaAnalysis(
                    `Decision Matrix for "${dilemmaInput}": 1) Does it protect your Faith & Mother's peace? 2) Does it compound your 100% academic goal in 90 days? 3) Choose the reversible fast experiment first.`
                  );
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#F5B041] text-slate-950 font-bold text-xs cursor-pointer"
              >
                Analyze
              </button>
            </div>
            {dilemmaAnalysis && <p className="text-xs text-emerald-300">{dilemmaAnalysis}</p>}
          </div>
        </div>
      )}

      {/* ARTICLE READER MODAL */}
      {selectedArticle && (
        <div className="fixed inset-0 z-modal bg-black/80 backdrop-blur-md flex items-start sm:items-center justify-center overflow-y-auto p-4">
          <div className="glass-panel rounded-3xl p-5 sm:p-6 w-full max-w-lg my-auto space-y-4">
            <div className="flex justify-between items-start gap-2">
              <div>
                <div className="text-xs text-[#00F0FF] font-semibold">{selectedArticle.source}</div>
                <h3 className="font-display text-lg font-bold text-white mt-1">{selectedArticle.title}</h3>
              </div>
              <button type="button" onClick={() => setSelectedArticle(null)} className="p-2 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">{selectedArticle.summary}</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  SoundFX.chime();
                  updateVault((prev) => ({
                    ...prev,
                    cornellNotes: [
                      {
                        id: `cn_fy_${Date.now()}`,
                        subject: 'IT',
                        title: selectedArticle.title,
                        cues: selectedArticle.source,
                        notes: selectedArticle.summary,
                        summary: `Saved from For You (${selectedArticle.url})`,
                        updatedAt: new Date().toISOString().slice(0, 10),
                      },
                      ...prev.cornellNotes,
                    ],
                  }));
                  setSelectedArticle(null);
                }}
                className="min-h-[42px] px-4 rounded-xl bg-[#00F0FF] text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <BookmarkPlus className="w-4 h-4" /> Save to Study Notes
              </button>
              <a
                href={(() => {
                  try {
                    const u = new URL(selectedArticle.url);
                    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '#';
                  } catch {
                    return '#';
                  }
                })()}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <ExternalLink className="w-4 h-4" /> Open Original
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
