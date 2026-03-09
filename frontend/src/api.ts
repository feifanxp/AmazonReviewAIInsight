import axios from 'axios';

const API_URL = 'http://localhost:8001';

export type Subcategory = 'automatic' | 'wrist' | 'other';

export interface Filters {
  asin?: string;
  brand?: string;
  subcategory?: Subcategory;
}

export const getFilters = async (brand?: string, subcategory?: Subcategory) => {
  const params: Record<string, string> = {};
  if (brand) params.brand = brand;
  if (subcategory) params.subcategory = subcategory;
  const response = await axios.get(`${API_URL}/filters`, { params });
  return response.data;
};

export const getReviews = async (filters: Filters) => {
  const params = new URLSearchParams();
  if (filters.asin) params.append('asin', filters.asin);
  if (filters.brand) params.append('brand', filters.brand);
  if (filters.subcategory) params.append('subcategory', filters.subcategory);

  const response = await axios.get(`${API_URL}/reviews`, { params });
  return response.data;
};

export interface ProductImageResult {
  imageUrl: string | null;
  title: string | null;
}

export const getProductImage = async (asin: string): Promise<ProductImageResult> => {
  const response = await axios.get(`${API_URL}/product/${encodeURIComponent(asin)}/image`);
  return response.data;
};

// ---------- 评论分析（CSV + 自定义 Prompt 批量分析） ----------

export interface CommentAnalysisProgress {
  current: number;
  total: number;
  message: string;
  rating?: number | null;
}

export interface CommentAnalysisResultItem {
  batch_index: number;
  batch_size: number;
  rating?: number | null;
  rating_label?: string;
  result: Record<string, unknown>;
}

export interface CommentAnalysisDone {
  total_batches: number;
  total_reviews: number;
  message: string;
}

export type CommentAnalysisEvent =
  | { event: 'progress'; data: CommentAnalysisProgress }
  | { event: 'result'; data: CommentAnalysisResultItem }
  | { event: 'done'; data: CommentAnalysisDone }
  | { event: 'error'; data: { message: string } };

export async function runCommentAnalysis(params: {
  file: File;
  prompt: string;
  batchSize: number;
  onEvent: (ev: CommentAnalysisEvent) => void;
}): Promise<void> {
  const form = new FormData();
  form.append('file', params.file);
  form.append('prompt', params.prompt);
  form.append('batch_size', String(params.batchSize));

  const response = await fetch(`${API_URL}/comment-analysis/analyze`, {
    method: 'POST',
    body: form,
    headers: {},
  });

  if (!response.ok) {
    const text = await response.text();
    params.onEvent({ event: 'error', data: { message: text || `HTTP ${response.status}` } });
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    params.onEvent({ event: 'error', data: { message: '无响应内容' } });
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    let eventType = '';
    let dataLine = '';

    for (const line of lines) {
      if (line.startsWith('event: ')) eventType = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataLine = line.slice(6);
      else if (line === '' && eventType && dataLine) {
        try {
          const data = JSON.parse(dataLine) as unknown;
          params.onEvent({ event: eventType as CommentAnalysisEvent['event'], data: data as CommentAnalysisEvent['data'] });
        } catch {
          // ignore parse error
        }
        eventType = '';
        dataLine = '';
      }
    }
  }

  // 剩余 buffer 可能是不完整事件，留到下次 chunk 再解析（此处为流结束，忽略）
}

// ---------- 关注点反查 ----------

export interface FocusLookupFilters {
  asin?: string;
  brand?: string;
  subcategory?: Subcategory;
  ratings?: number[];  // 1-5 星多选，空或不传表示不按星级筛选
}

export interface FocusLookupReview {
  id: number;
  asin: string | null;
  parent_asin: string | null;
  rating: number | null;
  title: string;
  text: string;
  translated_title: string;
  translated_text: string;
  product_title: string | null;
  brand: string | null;
  product_image_url: string | null;
}

export interface FocusLookupResult {
  keywords: string[];
  reviews: FocusLookupReview[];
}

export type FocusLookupStreamEvent =
  | { event: 'keywords'; data: { keywords: string[] } }
  | { event: 'search_done'; data: { count: number } }
  | { event: 'reviews'; data: FocusLookupResult }
  | { event: 'progress'; data: { current: number; total: number; message: string } }
  | { event: 'translation_batch'; data: { offset: number; translations: Array<{ title: string; text: string }> } }
  | { event: 'done'; data: { keywords: string[] } }
  | { event: 'error'; data: { message: string } };

export const expandFocusKeywords = async (focus: string): Promise<{ keywords: string[] }> => {
  const response = await axios.post(`${API_URL}/focus-lookup/expand-keywords`, {
    focus_area: focus.trim(),
  });
  return response.data;
};

export const focusLookupStream = async (params: {
  keywords: string[];
  filters?: FocusLookupFilters;
  limit?: number;
  onEvent: (ev: FocusLookupStreamEvent) => void;
}): Promise<void> => {
  const body = JSON.stringify({
    keywords: params.keywords,
    asin: params.filters?.asin ?? null,
    brand: params.filters?.brand ?? null,
    subcategory: params.filters?.subcategory ?? null,
    ratings: params.filters?.ratings?.length ? params.filters.ratings : null,
    limit: params.limit ?? 20,
  });
  const response = await fetch(`${API_URL}/focus-lookup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) {
    params.onEvent({ event: 'error', data: { message: `HTTP ${response.status}` } });
    return;
  }
  const reader = response.body?.getReader();
  if (!reader) {
    params.onEvent({ event: 'error', data: { message: '无响应内容' } });
    return;
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let eventType = '';
  let dataLine = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('event: ')) eventType = line.slice(7).trim();
      else if (line.startsWith('data: ')) dataLine = line.slice(6);
      else if (line === '' && eventType && dataLine) {
        try {
          const data = JSON.parse(dataLine) as FocusLookupStreamEvent['data'];
          params.onEvent({ event: eventType as FocusLookupStreamEvent['event'], data });
        } catch {
          // ignore
        }
        eventType = '';
        dataLine = '';
      }
    }
  }
};
