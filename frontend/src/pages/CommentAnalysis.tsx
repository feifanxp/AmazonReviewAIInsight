import React, { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  runCommentAnalysis,
  type CommentAnalysisResultItem,
  type CommentAnalysisEvent,
} from '../api';

const DEFAULT_PROMPT = `请对以下评论进行简要分析，返回一个 JSON 对象，包含：
- "summary": 本批评论的总体概括（一句话）
- "sentiment": 整体倾向 "positive" / "neutral" / "negative"
- "keywords": 出现频率较高的词或短语列表（数组）
- "user_persona": 用户画像（JSON 对象）
- "buying_motivation": 购买动机（JSON 对象）
- "focus_areas": 重点关注领域（数组）
以上内容如果有，则总结，如果没有，可以空着，但是不能编造内容
评论内容：
{reviews_text}`;

function CommentAnalysis() {
  const [file, setFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [batchSize, setBatchSize] = useState(10);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [progress, setProgress] = useState({ current: 0, total: 0, message: '' });
  const [results, setResults] = useState<CommentAnalysisResultItem[]>([]);
  const [errorMessage, setErrorMessage] = useState('');

  const onEvent = useCallback((ev: CommentAnalysisEvent) => {
    switch (ev.event) {
      case 'progress':
        setProgress({
          current: ev.data.current,
          total: ev.data.total,
          message: ev.data.message,
        });
        break;
      case 'result':
        setResults((prev) => [...prev, ev.data]);
        break;
      case 'done':
        setStatus('done');
        setProgress((p) => ({ ...p, message: ev.data.message }));
        break;
      case 'error':
        setStatus('error');
        setErrorMessage(ev.data.message);
        break;
      default:
        break;
    }
  }, []);

  const startAnalysis = async () => {
    if (!file) {
      setErrorMessage('请先选择 CSV 文件');
      return;
    }
    if (!prompt.trim()) {
      setErrorMessage('请输入分析 Prompt');
      return;
    }
    if (!prompt.includes('{reviews_text}')) {
      setErrorMessage('Prompt 中需包含占位符 {reviews_text}');
      return;
    }
    setErrorMessage('');
    setStatus('running');
    setResults([]);
    setProgress({ current: 0, total: 0, message: '准备中…' });

    try {
      await runCommentAnalysis({
        file,
        prompt: prompt.trim(),
        batchSize,
        onEvent,
      });
    } catch (e) {
      setStatus('error');
      setErrorMessage(e instanceof Error ? e.message : '分析请求失败');
    }
  };

  const exportCsv = () => {
    if (results.length === 0) return;
    const headers = ['batch_index', 'rating', 'rating_label', 'batch_size', 'analysis_result'];
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = results.map((r) =>
      [r.batch_index, r.rating ?? '', r.rating_label ?? '', r.batch_size, JSON.stringify(r.result)].map((c) => escape(String(c))).join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `comment_analysis_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setFile(null);
    setResults([]);
    setStatus('idle');
    setProgress({ current: 0, total: 0, message: '' });
    setErrorMessage('');
  };

  return (
    <div className="min-h-screen bg-gray-100">
      <nav className="bg-white shadow-sm border-b border-gray-200 px-4 py-3">
        <div className="max-w-5xl mx-auto flex items-center gap-4">
          <Link to="/" className="text-gray-600 hover:text-gray-900">
            首页
          </Link>
          <span className="text-gray-400">|</span>
          <span className="font-medium text-gray-900">评论分析</span>
          <span className="text-gray-400">|</span>
          <Link to="/focus-lookup" className="text-gray-600 hover:text-gray-900">
            关注点反查
          </Link>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <h1 className="text-2xl font-bold text-gray-800">评论分析</h1>
        <p className="text-gray-600">
          上传 CSV 格式的评论文件，设置分析 Prompt 与每批条数，通过大模型进行批量初步分析，并支持导出结果。
        </p>

        {/* 配置区 */}
        <div className="bg-white rounded-lg shadow-md p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">1. 导入评论文件</h2>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-md cursor-pointer hover:bg-emerald-700">
              <input
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  setFile(f ?? null);
                  if (f) setErrorMessage('');
                }}
              />
              选择 CSV 文件
            </label>
            {file && (
              <span className="text-gray-600">
                {file.name}（{(file.size / 1024).toFixed(1)} KB）
              </span>
            )}
          </div>

          <div>
            <h2 className="text-lg font-semibold text-gray-800 mt-6 mb-2">2. 分析 Prompt</h2>
            <p className="text-sm text-gray-500 mb-2">
              请确保 Prompt 中包含占位符 <code className="bg-gray-100 px-1 rounded">{'{reviews_text}'}</code>，将用于替换每批评论内容。
            </p>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={8}
              className="w-full border border-gray-300 rounded-md p-3 font-mono text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              placeholder="输入分析 Prompt，需包含 {reviews_text}"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">3. 每批条数</label>
            <input
              type="number"
              min={1}
              max={50}
              value={batchSize}
              onChange={(e) => setBatchSize(Number(e.target.value) || 10)}
              className="w-24 border border-gray-300 rounded-md px-3 py-2 focus:ring-2 focus:ring-emerald-500"
            />
            <span className="ml-2 text-gray-500">条/批（默认 10）</span>
          </div>

          {errorMessage && (
            <div className="text-red-600 bg-red-50 border border-red-200 rounded-md px-4 py-2">
              {errorMessage}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={startAnalysis}
              disabled={status === 'running'}
              className="px-5 py-2.5 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
            >
              {status === 'running' ? '分析中…' : '开始分析'}
            </button>
            {(status === 'done' || status === 'error') && (
              <button
                type="button"
                onClick={reset}
                className="px-5 py-2.5 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300"
              >
                重新设置
              </button>
            )}
          </div>
        </div>

        {/* 进度条 */}
        {(status === 'running' || status === 'done') && progress.total > 0 && (
          <div className="bg-white rounded-lg shadow-md p-6">
            <h2 className="text-lg font-semibold text-gray-800 mb-3">分析进度</h2>
            <div className="flex items-center gap-4">
              <div className="flex-1 h-3 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{
                    width: `${progress.total ? (progress.current / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span className="text-sm text-gray-600 whitespace-nowrap">
                {progress.current} / {progress.total} 批
              </span>
            </div>
            <p className="mt-2 text-sm text-gray-500">{progress.message}</p>
            {status === 'done' && (
              <p className="mt-2 text-emerald-600 font-medium">全部分析已完成</p>
            )}
          </div>
        )}

        {/* 结果列表 */}
        {results.length > 0 && (
          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-800">初步分析结果</h2>
              <button
                type="button"
                onClick={exportCsv}
                disabled={status !== 'done'}
                className="px-4 py-2 bg-slate-600 text-white rounded-md hover:bg-slate-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
              >
                导出 CSV
              </button>
            </div>
            <ul className="space-y-4">
              {results.map((r) => (
                <li key={r.batch_index} className="border border-gray-200 rounded-lg p-4 bg-gray-50/50">
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-medium text-gray-800">
                      {r.rating_label ? `${r.rating_label} · ` : ''}第 {r.batch_index + 1} 批
                    </span>
                    <span className="text-sm text-gray-500">本批 {r.batch_size} 条评论</span>
                  </div>
                  <pre className="text-sm text-gray-700 bg-white p-3 rounded border border-gray-100 overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(r.result, null, 2)}
                  </pre>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export default CommentAnalysis;
