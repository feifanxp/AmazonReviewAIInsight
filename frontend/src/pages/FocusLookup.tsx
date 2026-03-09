import { useState, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getFilters, expandFocusKeywords, focusLookupStream } from '../api';
import type { FocusLookupResult, FocusLookupFilters, Subcategory, FocusLookupStreamEvent } from '../api';

function highlightKeywords(text: string, keywords: string[]): ReactNode {
  if (!text || keywords.length === 0) return text;
  const terms = keywords.map((k) => k.trim()).filter(Boolean);
  const sorted = [...terms].sort((a, b) => b.length - a.length);
  const escaped = sorted
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .filter((k) => k.length > 0);
  if (escaped.length === 0) return text;
  try {
    const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
    const parts = text.split(regex);
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <mark key={i} className="bg-amber-300 text-gray-900 font-medium rounded px-0.5">
          {part}
        </mark>
      ) : (
        part
      )
    );
  } catch {
    return text;
  }
}

const SUBCATEGORY_OPTIONS: { value: '' | Subcategory; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'automatic', label: 'Automatic' },
  { value: 'wrist', label: 'Wrist' },
  { value: 'other', label: '其他' },
];

function FocusLookup() {
  const [focus, setFocus] = useState('');
  const [brands, setBrands] = useState<string[]>([]);
  const [asins, setAsins] = useState<string[]>([]);
  const [brand, setBrand] = useState('');
  const [asin, setAsin] = useState('');
  const [subcategory, setSubcategory] = useState<'' | Subcategory>('');
  const [selectedRatings, setSelectedRatings] = useState<number[]>([]);
  const [limit, setLimit] = useState(20);
  const [loading, setLoading] = useState(false);
  const [expandLoading, setExpandLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<FocusLookupResult | null>(null);
  const [editingKeywords, setEditingKeywords] = useState<string[] | null>(null);
  const [newKeyword, setNewKeyword] = useState('');
  const [streamKeywords, setStreamKeywords] = useState<string[]>([]);
  const [streamMessage, setStreamMessage] = useState('');
  const [streamCurrent, setStreamCurrent] = useState(0);
  const [streamTotal, setStreamTotal] = useState(0);

  useEffect(() => {
    const load = async () => {
      try {
        const data = await getFilters(undefined, subcategory || undefined);
        setBrands(data.brands);
        setAsins(data.asins);
      } catch (e) {
        console.error(e);
      }
    };
    load();
  }, [subcategory]);

  useEffect(() => {
    if (!brand) return;
    const load = async () => {
      try {
        const data = await getFilters(brand, subcategory || undefined);
        setAsins(data.asins);
        if (asin && !data.asins.includes(asin)) setAsin('');
      } catch (e) {
        console.error(e);
      }
    };
    load();
  }, [brand, subcategory]);

  const filters: FocusLookupFilters = {};
  if (brand) filters.brand = brand;
  if (asin) filters.asin = asin;
  if (subcategory) filters.subcategory = subcategory;
  if (selectedRatings.length > 0) filters.ratings = selectedRatings;

  const handleExpandKeywords = async () => {
    const trimmed = focus.trim();
    if (!trimmed) {
      setError('请先填写关注点');
      return;
    }
    setError('');
    setResult(null);
    setEditingKeywords(null);
    setExpandLoading(true);
    try {
      const { keywords } = await expandFocusKeywords(trimmed);
      setEditingKeywords(keywords.length ? keywords : [trimmed]);
    } catch (e: unknown) {
      const msg = e && typeof e === 'object' && 'message' in e ? String((e as Error).message) : '拆解关键词失败';
      setError(msg);
    } finally {
      setExpandLoading(false);
    }
  };

  const removeKeyword = (index: number) => {
    if (!editingKeywords) return;
    setEditingKeywords(editingKeywords.filter((_, i) => i !== index));
  };

  const addKeyword = () => {
    const kw = newKeyword.trim();
    if (!kw) return;
    setEditingKeywords((prev) => (prev ?? []).concat(kw));
    setNewKeyword('');
  };

  const handleConfirmLookup = async () => {
    const keywords = editingKeywords?.filter((k) => k.trim()) ?? [];
    if (keywords.length === 0) {
      setError('请至少保留一个关键词');
      return;
    }
    setError('');
    setResult(null);
    setStreamKeywords(keywords);
    setStreamMessage('正在检索评论…');
    setStreamCurrent(0);
    setStreamTotal(0);
    setLoading(true);
    try {
      await focusLookupStream({
        keywords,
        filters,
        limit,
        onEvent(ev: FocusLookupStreamEvent) {
          switch (ev.event) {
            case 'keywords':
              setStreamKeywords(ev.data.keywords);
              setStreamMessage('正在检索评论…');
              break;
            case 'search_done':
              setStreamMessage(`找到 ${ev.data.count} 条评论，正在翻译…`);
              setStreamTotal(ev.data.count);
              setStreamCurrent(0);
              break;
            case 'reviews':
              setResult(ev.data);
              setStreamMessage('译文加载中…');
              break;
            case 'progress':
              setStreamCurrent(ev.data.current);
              setStreamTotal(ev.data.total);
              setStreamMessage(ev.data.message);
              break;
            case 'translation_batch': {
              const { offset, translations } = ev.data;
              setResult((prev) => {
                if (!prev) return prev;
                const next = prev.reviews.map((r, i) => {
                  if (i >= offset && i < offset + translations.length) {
                    const t = translations[i - offset];
                    return { ...r, translated_title: t.title, translated_text: t.text };
                  }
                  return r;
                });
                return { ...prev, reviews: next };
              });
              break;
            }
            case 'done':
              setLoading(false);
              setStreamMessage('完成');
              break;
            case 'error':
              setError(ev.data.message);
              setLoading(false);
              break;
            default:
              break;
          }
        },
      });
    } catch (e: unknown) {
      const msg = e && typeof e === 'object' && 'message' in e ? String((e as Error).message) : '反查请求失败';
      setError(msg);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <nav className="bg-white shadow-sm border-b border-gray-200 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center gap-4">
          <Link to="/" className="text-gray-600 hover:text-gray-900">首页</Link>
          <span className="text-gray-400">|</span>
          <Link to="/comment-analysis" className="text-gray-600 hover:text-gray-900">评论分析</Link>
          <span className="text-gray-400">|</span>
          <span className="font-medium text-gray-900">关注点反查</span>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <h1 className="text-2xl font-bold text-gray-800">关注点反查</h1>
        <p className="text-gray-600">
          输入关注点，由大模型拆解为关键词，在本地数据库中检索相关评论，并翻译后逐条展示，便于查看具体评论内容。
        </p>

        <div className="bg-white rounded-lg shadow-md p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">关注点</label>
            <textarea
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              rows={3}
              className="w-full border border-gray-300 rounded-md p-3 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              placeholder="例如：用户对价格的敏感度、对物流速度的评价"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">品牌</label>
              <input
                type="text"
                list="focus-brand-list"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="w-full border border-gray-300 rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500"
                placeholder="可选"
              />
              <datalist id="focus-brand-list">
                {brands.map((b) => <option key={b} value={b} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ASIN</label>
              <select
                value={asin}
                onChange={(e) => setAsin(e.target.value)}
                className="w-full border border-gray-300 rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">全部</option>
                {asins.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">子类目</label>
              <select
                value={subcategory}
                onChange={(e) => setSubcategory((e.target.value || '') as '' | Subcategory)}
                className="w-full border border-gray-300 rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500"
              >
                {SUBCATEGORY_OPTIONS.map((o) => (
                  <option key={o.value || 'all'} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">评分星级</label>
            <p className="text-xs text-gray-500 mb-2">多选，不选则不过滤星级</p>
            <div className="flex flex-wrap gap-3">
              {[1, 2, 3, 4, 5].map((star) => {
                const checked = selectedRatings.includes(star);
                return (
                  <label
                    key={star}
                    className="inline-flex items-center gap-2 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setSelectedRatings((prev) =>
                          prev.includes(star) ? prev.filter((r) => r !== star) : [...prev, star].sort((a, b) => a - b)
                        );
                      }}
                      className="rounded border-gray-300 text-amber-500 focus:ring-amber-500"
                    />
                    <span className="text-sm text-gray-700">{star} 星</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">最多条数</label>
              <input
                type="number"
                min={1}
                max={50}
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value) || 20)}
                className="w-24 border border-gray-300 rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={handleExpandKeywords}
                disabled={expandLoading || loading || !focus.trim()}
                className="px-5 py-2.5 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {expandLoading ? '拆解中…' : '拆解关键词'}
              </button>
            </div>
          </div>

          {editingKeywords !== null && (
            <div className="bg-white rounded-lg shadow-md p-6 space-y-4">
              <h2 className="text-lg font-semibold text-gray-800">确认检索关键词</h2>
              <p className="text-sm text-gray-600">可删除不需要的关键词，或输入新关键词后点击「添加」。确认后点击「确认并反查」执行查询。</p>
              <div className="flex flex-wrap gap-2">
                {editingKeywords.map((kw, i) => (
                  <span
                    key={`${kw}-${i}`}
                    className="inline-flex items-center gap-1 pl-2 pr-1 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={() => removeKeyword(i)}
                      className="p-0.5 rounded hover:bg-emerald-200 text-emerald-700"
                      aria-label="删除"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addKeyword())}
                  placeholder="输入新关键词后回车或点击添加"
                  className="border border-gray-300 rounded-md px-3 py-2 text-sm w-64 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={addKeyword}
                  disabled={!newKeyword.trim()}
                  className="px-3 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                >
                  添加
                </button>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleConfirmLookup}
                  disabled={loading || editingKeywords.length === 0}
                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {loading ? '反查中…' : '确认并反查'}
                </button>
                <button
                  type="button"
                  onClick={() => { setEditingKeywords(null); setError(''); }}
                  disabled={loading}
                  className="px-5 py-2.5 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 disabled:opacity-50"
                >
                  重新拆解
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="text-red-600 bg-red-50 border border-red-200 rounded-md px-4 py-2">
              {error}
            </div>
          )}
        </div>

        {(loading || streamKeywords.length > 0) && (
          <div className="bg-white rounded-lg shadow-md p-6 space-y-4">
            <h2 className="text-lg font-semibold text-gray-800">实时状态</h2>
            {streamKeywords.length > 0 && (
              <div>
                <p className="text-sm font-medium text-gray-700 mb-1">拆解出的关键词</p>
                <p className="text-sm text-gray-600 flex flex-wrap gap-1.5">
                  {streamKeywords.map((k) => (
                    <span
                      key={k}
                      className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200"
                    >
                      {k}
                    </span>
                  ))}
                </p>
              </div>
            )}
            <div>
              <p className="text-sm font-medium text-gray-700 mb-1">当前步骤</p>
              <p className="text-sm text-gray-600">{streamMessage}</p>
            </div>
            {streamTotal > 0 && (
              <div>
                <p className="text-sm font-medium text-gray-700 mb-2">翻译进度</p>
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-3 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300"
                      style={{
                        width: `${streamTotal ? (streamCurrent / streamTotal) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <span className="text-sm text-gray-600 whitespace-nowrap">
                    {streamCurrent} / {streamTotal}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {result && (
          <div className="bg-white rounded-lg shadow-md p-6 space-y-4">
            <h2 className="text-lg font-semibold text-gray-800">反查结果</h2>

            {result.keywords.length > 0 && (
              <p className="text-sm text-gray-600">
                <span className="font-medium">检索关键词：</span>
                {result.keywords.join('、')}
              </p>
            )}

            <p className="text-sm text-gray-500">共 {result.reviews.length} 条评论</p>

            <ul className="space-y-4">
              {result.reviews.map((r) => (
                <li
                  key={r.id}
                  className="border border-gray-200 rounded-lg p-4 bg-gray-50/50 hover:bg-gray-50"
                >
                  <div className="flex gap-4 mb-3">
                    {r.product_image_url && (
                      <div className="flex-shrink-0">
                        <img
                          src={r.product_image_url}
                          alt={r.product_title || '商品图'}
                          className="w-20 h-20 object-contain rounded border border-gray-200 bg-white"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 mb-1">
                        {r.parent_asin && (
                          <span className="font-mono text-gray-700 bg-gray-100 px-1.5 py-0.5 rounded">
                            ASIN: {r.parent_asin}
                          </span>
                        )}
                        {r.rating != null && (
                          <span className="font-medium text-amber-600">{r.rating} 星</span>
                        )}
                        {r.brand && <span>{r.brand}</span>}
                      </div>
                      {r.product_title && (
                        <p className="text-sm font-medium text-gray-800 truncate" title={r.product_title}>
                          商品名：{r.product_title}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div>
                      <span className="text-xs text-gray-400 font-medium">标题</span>
                      <p className="text-gray-700 mt-0.5 whitespace-pre-wrap break-words">
                        {highlightKeywords(r.title, result.keywords)}
                      </p>
                      <p className="text-sm text-emerald-700 mt-1 border-l-2 border-emerald-200 pl-2">
                        {r.translated_title ? `译文：${r.translated_title}` : <span className="text-gray-400">译文：翻译中…</span>}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-gray-400 font-medium">内容</span>
                      <p className="text-gray-700 mt-0.5 whitespace-pre-wrap break-words">
                        {highlightKeywords(r.text, result.keywords)}
                      </p>
                      <p className="text-sm text-emerald-700 mt-1 border-l-2 border-emerald-200 pl-2 whitespace-pre-wrap break-words">
                        {r.translated_text ? `译文：${r.translated_text}` : <span className="text-gray-400">译文：翻译中…</span>}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default FocusLookup;
