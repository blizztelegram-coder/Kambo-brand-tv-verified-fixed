export interface MediaItem {
  id: string;
  title: string;
  category: 'movies' | 'series' | 'bongo' | 'music' | 'live';
  genre: string;
  year?: number;
  rating?: string;
  duration?: string;
  seasons?: string;
  match?: string;
  description: string;
  thumbnail: string;
  videoUrl: string;
  featured?: boolean;
  currentShow?: string;
  viewers?: string;
}

export interface ChatMessage {
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
}
