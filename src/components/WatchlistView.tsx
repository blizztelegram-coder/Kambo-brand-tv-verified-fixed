import React from 'react';
import { Bookmark, Play, Trash2, Film } from 'lucide-react';
import { MediaItem } from '../types';

interface WatchlistViewProps {
  watchlist: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onRemove: (id: string) => void;
  onExplore: () => void;
}

export const WatchlistView: React.FC<WatchlistViewProps> = ({
  watchlist,
  onPlay,
  onRemove,
  onExplore
}) => {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="flex items-center justify-between border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight flex items-center gap-3">
            <Bookmark className="w-7 h-7 text-red-500" />
            My Watchlist
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Saved movies, series, Bongo films, and music videos ready for streaming.
          </p>
        </div>
        <span className="px-3 py-1 bg-slate-900 border border-slate-800 rounded-xl text-xs font-semibold text-slate-300">
          {watchlist.length} {watchlist.length === 1 ? 'Title' : 'Titles'}
        </span>
      </div>

      {watchlist.length === 0 ? (
        <div className="text-center py-20 bg-slate-900/40 rounded-3xl border border-slate-800/80 space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-slate-500">
            <Film className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-white">Your Watchlist is Empty</h3>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Explore our catalog of movies, Bongo dramas, and live TV channels and click 'My List' to save titles here.
            </p>
          </div>
          <button
            onClick={onExplore}
            className="px-6 py-2.5 bg-red-600 hover:bg-red-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-red-600/30 transition-all hover:scale-105"
          >
            Explore Catalog
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {watchlist.map(item => (
            <div
              key={item.id}
              className="bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 group hover:border-red-500/50 transition-all shadow-xl flex flex-col"
            >
              <div className="relative aspect-video bg-slate-950 overflow-hidden">
                <img
                  src={item.thumbnail}
                  alt={item.title}
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                  <button
                    onClick={() => onPlay(item)}
                    className="w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg"
                    title="Play"
                  >
                    <Play className="w-4 h-4 fill-white ml-0.5" />
                  </button>
                  <button
                    onClick={() => onRemove(item.id)}
                    className="w-10 h-10 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-red-400 flex items-center justify-center shadow-lg"
                    title="Remove"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 flex flex-col flex-grow justify-between space-y-2">
                <div>
                  <span className="text-[10px] font-semibold text-red-500 uppercase tracking-wider">
                    {item.category}
                  </span>
                  <h3 className="text-sm font-bold text-white line-clamp-1 mt-0.5">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                    {item.description}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span>{item.year || 2025}</span>
                  <span className="font-medium text-slate-300">{item.genre}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
