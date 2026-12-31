import React from 'react';
import { Play, Plus, Check, Star, Radio } from 'lucide-react';
import { MediaItem } from '../types';

interface MediaRowProps {
  title: string;
  items: MediaItem[];
  watchlistIds: string[];
  onPlay: (item: MediaItem) => void;
  onToggleWatchlist: (id: string) => void;
}

export const MediaRow: React.FC<MediaRowProps> = ({
  title,
  items,
  watchlistIds,
  onPlay,
  onToggleWatchlist,
}) => {
  if (!items || items.length === 0) return null;

  return (
    <div className="py-6 space-y-4">
      {/* Row Title */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
        <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2">
          <span className="w-1.5 h-6 bg-red-600 rounded-full" />
          {title}
        </h2>
      </div>

      {/* Horizontal Scrollable Carousel */}
      <div className="relative">
        <div className="flex gap-4 overflow-x-auto pb-4 pt-2 px-4 sm:px-6 lg:px-8 scrollbar-none snap-x">
          {items.map((item) => {
            const isInWatchlist = watchlistIds.includes(item.id);
            return (
              <div
                key={item.id}
                className="flex-none w-64 sm:w-72 bg-slate-900 rounded-2xl overflow-hidden border border-slate-800/80 group hover:border-red-500/50 transition-all duration-300 snap-start shadow-xl flex flex-col"
              >
                {/* Thumbnail Container */}
                <div className="relative aspect-video overflow-hidden bg-slate-950">
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                    <button
                      onClick={() => onPlay(item)}
                      className="w-11 h-11 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-600/40 transform hover:scale-110 transition-transform"
                      title="Play"
                    >
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    </button>
                    <button
                      onClick={() => onToggleWatchlist(item.id)}
                      className="w-11 h-11 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow-lg transform hover:scale-110 transition-transform"
                      title={isInWatchlist ? "Remove from Watchlist" : "Add to Watchlist"}
                    >
                      {isInWatchlist ? (
                        <Check className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <Plus className="w-5 h-5 text-slate-200" />
                      )}
                    </button>
                  </div>

                  {/* Category / Live Badge */}
                  <div className="absolute top-2 left-2">
                    {item.category === 'live' ? (
                      <span className="px-2 py-0.5 bg-red-600 text-white text-[10px] font-bold rounded-md flex items-center gap-1 shadow">
                        <Radio className="w-3 h-3 animate-pulse" />
                        LIVE
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-slate-950/80 backdrop-blur-sm text-slate-200 text-[10px] font-semibold rounded-md uppercase border border-slate-800">
                        {item.category}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-4 flex flex-col flex-grow justify-between space-y-2">
                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                      <span className="text-amber-400 font-medium flex items-center gap-1">
                        <Star className="w-3 h-3 fill-amber-400" />
                        {item.match || '95%'}
                      </span>
                      <span>{item.year || 2025}</span>
                    </div>
                    <h3 className="text-sm font-bold text-white group-hover:text-red-400 transition-colors line-clamp-1">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                      {item.description}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate max-w-[140px]">{item.genre}</span>
                    <span className="font-semibold text-slate-300">
                      {item.duration || item.seasons || item.viewers || 'HD'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
