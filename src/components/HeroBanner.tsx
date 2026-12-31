import React from 'react';
import { Play, Plus, Check, Info, Star } from 'lucide-react';
import { MediaItem } from '../types';

interface HeroBannerProps {
  item: MediaItem;
  onPlay: (item: MediaItem) => void;
  onToggleWatchlist: (id: string) => void;
  isInWatchlist: boolean;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  item,
  onPlay,
  onToggleWatchlist,
  isInWatchlist
}) => {
  if (!item) return null;

  return (
    <div className="relative w-full h-[520px] sm:h-[600px] overflow-hidden">
      {/* Background Image with Scrim */}
      <div className="absolute inset-0">
        <img
          src={item.thumbnail}
          alt={item.title}
          className="w-full h-full object-cover object-center scale-105 animate-fade-in"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/70 to-transparent" />
      </div>

      {/* Content Overlay */}
      <div className="absolute inset-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col justify-end pb-16">
        <div className="max-w-2xl space-y-4">
          {/* Metadata Chips / Badges */}
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-300">
            <span className="px-2.5 py-1 rounded-md bg-red-600/90 text-white uppercase tracking-wider text-[10px]">
              Featured {item.category}
            </span>
            <span className="flex items-center gap-1 text-amber-400">
              <Star className="w-3.5 h-3.5 fill-amber-400" />
              {item.match || '98% Match'}
            </span>
            <span>{item.year || 2025}</span>
            <span className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900/60 text-[10px]">
              {item.rating || 'TV-14'}
            </span>
            {item.duration && <span>{item.duration}</span>}
            {item.seasons && <span>{item.seasons}</span>}
          </div>

          {/* Title */}
          <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
            {item.title}
          </h1>

          {/* Description */}
          <p className="text-sm sm:text-base text-slate-300 line-clamp-3 leading-relaxed">
            {item.description}
          </p>

          {/* Action Buttons */}
          <div className="flex items-center gap-4 pt-2">
            <button
              onClick={() => onPlay(item)}
              className="flex items-center gap-2 px-6 py-3 bg-red-600 hover:bg-red-500 text-white font-semibold rounded-xl text-sm shadow-xl shadow-red-600/30 transition-all hover:scale-105 active:scale-95"
            >
              <Play className="w-4 h-4 fill-white" />
              Play Now
            </button>

            <button
              onClick={() => onToggleWatchlist(item.id)}
              className="flex items-center gap-2 px-5 py-3 bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold rounded-xl text-sm backdrop-blur-sm transition-all hover:scale-105 active:scale-95"
            >
              {isInWatchlist ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  In Watchlist
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 text-slate-300" />
                  My List
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
