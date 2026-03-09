import { useState } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import FilterSection from './components/FilterSection';
import ReviewList from './components/ReviewList';
import CommentAnalysis from './pages/CommentAnalysis';
import FocusLookup from './pages/FocusLookup';
import type { Filters } from './api';

function HomePage() {
  const [filters, setFilters] = useState<Filters | null>(null);

  const handleApplyFilters = (newFilters: Filters) => {
    setFilters(newFilters);
  };

  const handleClearFilters = () => {
    setFilters(null);
  };

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <nav className="max-w-6xl mx-auto mb-4 flex justify-end">
        <Link to="/comment-analysis" className="text-emerald-600 hover:text-emerald-800 font-medium">
          评论分析
        </Link>
        <Link to="/focus-lookup" className="text-emerald-600 hover:text-emerald-800 font-medium">
          关注点反查
        </Link>
      </nav>
      <h1 className="text-3xl font-bold text-center mb-8 text-gray-800">Blood Pressure Monitor Reviews</h1>
      <div className="max-w-6xl mx-auto space-y-6">
        <FilterSection onApply={handleApplyFilters} onClear={handleClearFilters} />
        <ReviewList filters={filters} />
      </div>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/comment-analysis" element={<CommentAnalysis />} />
        <Route path="/focus-lookup" element={<FocusLookup />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
