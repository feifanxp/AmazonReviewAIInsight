import React, { useEffect, useState } from 'react';
import { getReviews } from '../api';
import type { Filters } from '../api';

interface Review {
  id: number;
  title: string;
  text: string;
  rating: number;
  asin: string;
  parent_asin: string;
  brand: string;
  product_title: string;
  timestamp: number;
}

interface ReviewListProps {
  filters: Filters | null;
}

const ReviewList: React.FC<ReviewListProps> = ({ filters }) => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);

  const exportToCsv = () => {
    if (reviews.length === 0) return;
    const headers = ['id', 'brand', 'parent_asin', 'asin', 'product_title', 'rating', 'title', 'text', 'timestamp'];
    const escapeCsv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = reviews.map((r) =>
      [
        r.id,
        r.brand,
        r.parent_asin,
        r.asin,
        r.product_title,
        r.rating,
        r.title,
        r.text,
        new Date(r.timestamp).toISOString(),
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'filtered_reviews.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const fetchReviews = async () => {
      if (!filters) {
        setReviews([]);
        return;
      }
      setLoading(true);
      try {
        const data = await getReviews(filters);
        setReviews(data);
      } catch (error) {
        console.error("Failed to fetch reviews", error);
      } finally {
        setLoading(false);
      }
    };
    fetchReviews();
  }, [filters]);

  return (
    <div className="bg-white p-6 rounded-lg shadow-md mb-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold">筛选结果</h2>
        <button
          onClick={exportToCsv}
          disabled={reviews.length === 0}
          className="px-4 py-2 bg-emerald-600 text-white rounded-md disabled:bg-gray-300 disabled:cursor-not-allowed hover:bg-emerald-700"
        >
          导出 CSV
        </button>
      </div>
      {loading ? (
        <p className="text-gray-500">Loading reviews...</p>
      ) : !filters ? (
        <p className="text-gray-500">请先设置筛选条件并点击“筛选”。</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Product (ASIN)</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Rating</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Review Title</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Content</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {reviews.map(review => (
                <tr key={review.id}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    <div className="flex flex-col">
                      <span className="font-medium text-gray-900">{review.brand || 'Unknown Brand'}</span>
                      <span className="text-xs text-gray-500">{review.parent_asin}</span>
                      <span className="text-xs text-gray-400">{review.asin}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${
                      review.rating >= 4 ? 'bg-green-100 text-green-800' : 
                      review.rating >= 3 ? 'bg-yellow-100 text-yellow-800' : 
                      'bg-red-100 text-red-800'
                    }`}>
                      {review.rating} ★
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-900 max-w-xs truncate" title={review.title}>
                    {review.title}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500 max-w-md truncate" title={review.text}>
                    {review.text}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {new Date(review.timestamp).toLocaleDateString()}
                  </td>
                </tr>
              ))}
              {reviews.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-sm text-gray-500">
                    没有找到符合条件的评论。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ReviewList;
