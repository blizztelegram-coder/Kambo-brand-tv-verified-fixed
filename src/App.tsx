import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { HeroBanner } from './components/HeroBanner';
import { MediaRow } from './components/MediaRow';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { AiBotModal } from './components/AiBotModal';
import { WatchlistView } from './components/WatchlistView';
import { ProfileView } from './components/ProfileView';
import { MediaItem } from './types';
import { Film, Clapperboard, Tv, Music, Radio } from 'lucide-react';

export default function App() {
  const [currentTab, setCurrentTab] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [catalog, setCatalog] = useState<MediaItem[]>([]);
  const [watchlistIds, setWatchlistIds] = useState<string[]>(['m1', 's1', 'b1']);
  const [watchlistItems, setWatchlistItems] = useState<MediaItem[]>([]);
  const [playingItem, setPlayingItem] = useState<MediaItem | null>(null);
  const [aiBotOpen, setAiBotOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Fetch catalog on load
  useEffect(() => {
    fetch('/api/catalog')
      .then(res => res.json())
      .then(data => {
        setCatalog(data);
        setLoading(false);
      })
      .catch(err => {
        console.error('Error fetching catalog:', err);
        setLoading(false);
      });

    fetch('/api/watchlist')
      .then(res => res.json())
      .then(data => {
        setWatchlistItems(data);
        setWatchlistIds(data.map((item: MediaItem) => item.id));
      })
      .catch(err => console.error('Error fetching watchlist:', err));
  }, []);

  const handleToggleWatchlist = async (id: string) => {
    try {
      const res = await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.success) {
        setWatchlistIds(data.watchlist);
        // Refresh watchlist items
        const wlRes = await fetch('/api/watchlist');
        const wlData = await wlRes.json();
        setWatchlistItems(wlData);
      }
    } catch (err) {
      console.error('Error updating watchlist:', err);
    }
  };

  // Filter catalog based on search query or tab
  const filteredCatalog = catalog.filter(item => {
    const matchesSearch = searchQuery
      ? item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.genre.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.description.toLowerCase().includes(searchQuery.toLowerCase())
      : true;

    if (currentTab === 'all') return matchesSearch;
    return item.category === currentTab && matchesSearch;
  });

  const featuredItem = catalog.find(item => item.featured) || catalog[0];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col selection:bg-red-600 selection:text-white">
      {/* Navbar */}
      <Navbar
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        watchlistCount={watchlistIds.length}
        onOpenAiBot={() => setAiBotOpen(true)}
      />

      {/* Main Body Content */}
      <main className="flex-1">
        {loading ? (
          <div className="flex items-center justify-center h-[70vh]">
            <div className="text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-red-600 flex items-center justify-center animate-spin mx-auto shadow-lg shadow-red-600/50">
                <Tv className="w-6 h-6 text-white" />
              </div>
              <p className="text-sm font-semibold text-slate-400">Loading KAMBO BRAND TV...</p>
            </div>
          </div>
        ) : currentTab === 'watchlist' ? (
          <WatchlistView
            watchlist={watchlistItems}
            onPlay={item => setPlayingItem(item)}
            onRemove={handleToggleWatchlist}
            onExplore={() => setCurrentTab('all')}
          />
        ) : currentTab === 'profile' ? (
          <ProfileView />
        ) : searchQuery ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
            <h2 className="text-2xl font-black text-white">
              Search Results for "{searchQuery}" ({filteredCatalog.length})
            </h2>
            {filteredCatalog.length === 0 ? (
              <p className="text-sm text-slate-400 py-12 text-center">
                No titles found matching your search. Try another keyword or category!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                {filteredCatalog.map(item => (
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
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button
                          onClick={() => setPlayingItem(item)}
                          className="w-11 h-11 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                        >
                          <span className="ml-0.5">▶</span>
                        </button>
                      </div>
                    </div>
                    <div className="p-4 flex flex-col flex-grow justify-between space-y-2">
                      <div>
                        <span className="text-[10px] font-semibold text-red-500 uppercase">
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
        ) : (
          <>
            {/* Hero Banner (Only shown on 'all' tab when no search query) */}
            {currentTab === 'all' && featuredItem && (
              <HeroBanner
                item={featuredItem}
                onPlay={item => setPlayingItem(item)}
                onToggleWatchlist={handleToggleWatchlist}
                isInWatchlist={watchlistIds.includes(featuredItem.id)}
              />
            )}

            {/* Categorized Rows */}
            <div className="space-y-4 py-8">
              {currentTab === 'all' ? (
                <>
                  <MediaRow
                    title="Trending Blockbusters & Movies"
                    items={catalog.filter(i => i.category === 'movies')}
                    watchlistIds={watchlistIds}
                    onPlay={item => setPlayingItem(item)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                  <MediaRow
                    title="Bongo Swahili Hits & Dramas"
                    items={catalog.filter(i => i.category === 'bongo')}
                    watchlistIds={watchlistIds}
                    onPlay={item => setPlayingItem(item)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                  <MediaRow
                    title="Hit Series & Epics"
                    items={catalog.filter(i => i.category === 'series')}
                    watchlistIds={watchlistIds}
                    onPlay={item => setPlayingItem(item)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                  <MediaRow
                    title="Afrobeat & Live Music Sessions"
                    items={catalog.filter(i => i.category === 'music')}
                    watchlistIds={watchlistIds}
                    onPlay={item => setPlayingItem(item)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                  <MediaRow
                    title="Live TV Broadcast Channels"
                    items={catalog.filter(i => i.category === 'live')}
                    watchlistIds={watchlistIds}
                    onPlay={item => setPlayingItem(item)}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                </>
              ) : (
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
                  <h2 className="text-2xl font-black text-white capitalize flex items-center gap-2">
                    <span className="w-1.5 h-6 bg-red-600 rounded-full" />
                    {currentTab} Streaming Collection
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                    {filteredCatalog.map(item => (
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
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <button
                              onClick={() => setPlayingItem(item)}
                              className="w-11 h-11 rounded-full bg-red-600 text-white flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                            >
                              <span className="ml-0.5">▶</span>
                            </button>
                          </div>
                        </div>
                        <div className="p-4 flex flex-col flex-grow justify-between space-y-2">
                          <div>
                            <span className="text-[10px] font-semibold text-red-500 uppercase">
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
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-slate-950 border-t border-slate-900 py-8 text-center text-xs text-slate-400 space-y-2">
        <div className="flex items-center justify-center gap-6 font-medium text-slate-400">
          <button onClick={() => setCurrentTab('all')} className="hover:text-white transition-colors">Home</button>
          <button onClick={() => setCurrentTab('movies')} className="hover:text-white transition-colors">Movies</button>
          <button onClick={() => setCurrentTab('series')} className="hover:text-white transition-colors">Series</button>
          <button onClick={() => setCurrentTab('bongo')} className="hover:text-white transition-colors">Bongo Movies</button>
          <button onClick={() => setCurrentTab('music')} className="hover:text-white transition-colors">Music</button>
          <button onClick={() => setCurrentTab('live')} className="hover:text-white transition-colors">Live TV</button>
        </div>
        <p>© 2025 KAMBO BRAND TV. All rights reserved. Built for ultimate entertainment.</p>
      </footer>

      {/* Video Player Modal */}
      {playingItem && (
        <VideoPlayerModal item={playingItem} onClose={() => setPlayingItem(null)} />
      )}

      {/* AI Bot Guide Modal */}
      {aiBotOpen && (
        <AiBotModal onClose={() => setAiBotOpen(false)} />
      )}
    </div>
  );
}
