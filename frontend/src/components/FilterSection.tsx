import React, { useEffect, useState } from 'react';
import { getFilters, getProductImage } from '../api';
import type { Filters, Subcategory } from '../api';

const SUBCATEGORY_OPTIONS: { value: '' | Subcategory; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'automatic', label: 'Automatic' },
  { value: 'wrist', label: 'Wrist' },
  { value: 'other', label: '其他' },
];

interface FilterSectionProps {
  onApply: (filters: Filters) => void;
  onClear: () => void;
}

const FilterSection: React.FC<FilterSectionProps> = ({ onApply, onClear }) => {
  const [brands, setBrands] = useState<string[]>([]);
  const [asins, setAsins] = useState<string[]>([]);
  
  const [selectedBrand, setSelectedBrand] = useState<string>('');
  const [selectedAsin, setSelectedAsin] = useState<string>('');
  const [selectedSubcategory, setSelectedSubcategory] = useState<'' | Subcategory>('');
  const [productImageUrl, setProductImageUrl] = useState<string | null>(null);
  const [productImageLoading, setProductImageLoading] = useState(false);
  const [productImageError, setProductImageError] = useState<string | null>(null);

  useEffect(() => {
    const fetchFilters = async () => {
      try {
        const data = await getFilters(undefined, selectedSubcategory || undefined);
        setBrands(data.brands);
        setAsins(data.asins);
      } catch (error) {
        console.error("Failed to fetch filters", error);
      }
    };
    fetchFilters();
  }, [selectedSubcategory]);

  useEffect(() => {
    setProductImageUrl(null);
    setProductImageError(null);
  }, [selectedAsin]);

  useEffect(() => {
    const fetchAsinsByBrand = async () => {
      try {
        const exactBrand = selectedBrand && brands.includes(selectedBrand) ? selectedBrand : undefined;
        const data = await getFilters(exactBrand, selectedSubcategory || undefined);
        setAsins(data.asins);
        if (selectedAsin && !data.asins.includes(selectedAsin)) {
          setSelectedAsin('');
        }
      } catch (error) {
        console.error("Failed to fetch ASINs for brand", error);
      }
    };

    fetchAsinsByBrand();
  }, [selectedBrand, brands, selectedAsin, selectedSubcategory]);

  const handleApply = () => {
    onApply({
      brand: selectedBrand || undefined,
      asin: selectedAsin || undefined,
      subcategory: selectedSubcategory || undefined,
    });
  };

  const handleClear = () => {
    setSelectedBrand('');
    setSelectedAsin('');
    setSelectedSubcategory('');
    setProductImageUrl(null);
    setProductImageError(null);
    onClear();
  };

  const handleFetchProductImage = async () => {
    if (!selectedAsin) return;
    setProductImageLoading(true);
    setProductImageError(null);
    try {
      const result = await getProductImage(selectedAsin);
      setProductImageUrl(result.imageUrl);
      if (!result.imageUrl) {
        setProductImageError('该产品暂无头图');
      }
    } catch (err) {
      setProductImageUrl(null);
      setProductImageError('获取头图失败');
    } finally {
      setProductImageLoading(false);
    }
  };

  return (
    <div className="bg-white p-6 rounded-lg shadow-md mb-6">
      <h2 className="text-xl font-semibold mb-4">评论筛选</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">品牌</label>
          <input
            type="text"
            list="brand-options"
            placeholder="输入品牌关键字自动匹配"
            className="w-full border border-gray-300 rounded-md p-2 focus:ring-blue-500 focus:border-blue-500"
            value={selectedBrand}
            onChange={(e) => setSelectedBrand(e.target.value)}
          />
          <datalist id="brand-options">
            {brands.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">ASIN</label>
          <select 
            className="w-full border border-gray-300 rounded-md p-2 focus:ring-blue-500 focus:border-blue-500"
            value={selectedAsin}
            onChange={(e) => setSelectedAsin(e.target.value)}
          >
            <option value="">All ASINs</option>
            {asins.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">子类目</label>
          <select
            className="w-full border border-gray-300 rounded-md p-2 focus:ring-blue-500 focus:border-blue-500"
            value={selectedSubcategory}
            onChange={(e) => setSelectedSubcategory((e.target.value || '') as '' | Subcategory)}
          >
            {SUBCATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value || 'all'} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>

      {selectedAsin && (
        <div className="mt-4 pt-4 border-t border-gray-200">
          <label className="block text-sm font-medium text-gray-700 mb-2">产品头图</label>
          <div className="flex flex-wrap items-start gap-4">
            <button
              type="button"
              onClick={handleFetchProductImage}
              disabled={productImageLoading}
              className="px-4 py-2 bg-amber-500 text-white rounded-md hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {productImageLoading ? '加载中…' : '获取产品头图'}
            </button>
            {productImageError && (
              <span className="text-sm text-red-600">{productImageError}</span>
            )}
            {productImageUrl && (
              <div className="flex-shrink-0">
                <img
                  src={productImageUrl}
                  alt={`ASIN ${selectedAsin} 产品图`}
                  className="max-h-40 rounded-md border border-gray-200 object-contain"
                />
              </div>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex gap-3">
        <button
          onClick={handleApply}
          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
        >
          筛选
        </button>
        <button
          onClick={handleClear}
          className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300"
        >
          清除筛选
        </button>
      </div>
    </div>
  );
};

export default FilterSection;
