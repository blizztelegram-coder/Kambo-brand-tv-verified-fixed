import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import htm from 'htm';
import {
  computePlaybackAccess,
  getEffectiveDuration,
  clampPreviewTime,
  isPreviewExceeded,
  normalizeVolumeLevel,
  readCurrentDeviceVolume,
  computeDownloadProgress,
  sanitizeDownloadFilename,
} from './playbackGuards';

class KamboAppBoundary extends React.Component<
  {children: React.ReactNode},
  {failed: boolean}
> {
  state = {failed: false};

  static getDerivedStateFromError() {
    return {failed: true};
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Kambo app render failed:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const isEn = (() => {
      try {
        const saved = localStorage.getItem('kambo-lang');
        if (saved === 'en' || saved === 'sw') return saved === 'en';
        const prefs = JSON.parse(localStorage.getItem('kambo-prefs') || '{}');
        if (prefs?.lang === 'en') return true;
        if (prefs?.lang === 'sw') return false;
      } catch {}
      return (navigator.language || '').toLowerCase().startsWith('en');
    })();

    return React.createElement(
      'main',
      {
        role: 'alert',
        style: {
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '28px 24px',
          textAlign: 'center',
          background:
            'radial-gradient(640px 380px at 50% 0%, rgba(37,99,235,0.2), transparent 72%), #040714',
          color: '#f0f6ff',
          fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
        },
      },
      React.createElement('img', {
        src: '/pwa-192x192.png',
        alt: 'Kambo Brand TV',
        style: {
          width: '48px',
          height: '48px',
          borderRadius: '12px',
          objectFit: 'cover',
          background: '#000',
          border: '1px solid rgba(148,163,184,0.22)',
          marginBottom: '20px',
        },
        onError: (e: React.SyntheticEvent<HTMLImageElement>) => {
          e.currentTarget.style.display = 'none';
        },
      }),
      React.createElement(
        'svg',
        {
          width: 60,
          height: 60,
          viewBox: '0 0 72 72',
          fill: 'none',
          'aria-hidden': 'true',
          style: { marginBottom: '18px' },
        },
        React.createElement('circle', {
          cx: 36,
          cy: 36,
          r: 28,
          stroke: 'rgba(96,165,250,0.35)',
          strokeWidth: 2.5,
        }),
        React.createElement('path', {
          d: 'M36 22v18',
          stroke: '#60a5fa',
          strokeWidth: 3.6,
          strokeLinecap: 'round',
        }),
        React.createElement('circle', { cx: 36, cy: 49, r: 2.6, fill: '#60a5fa' }),
      ),
      React.createElement(
        'p',
        {
          style: {
            margin: '0 0 10px',
            fontSize: '13px',
            fontWeight: '600',
            color: '#60a5fa',
            letterSpacing: '0.02em',
          },
        },
        isEn ? 'Connection interrupted · Kambo Brand TV' : 'Hitilafu ya muda · Kambo Brand TV',
      ),
      React.createElement(
        'h1',
        {
          style: {
            margin: '0 0 12px',
            fontSize: 'clamp(1.55rem, 4.5vw, 2.15rem)',
            fontWeight: '800',
            letterSpacing: '-0.025em',
            lineHeight: '1.15',
          },
        },
        isEn ? 'Unable to load this screen' : 'Imeshindikana kupakia ukurasa huu',
      ),
      React.createElement(
        'p',
        {
          style: {
            margin: '0 0 26px',
            maxWidth: '42ch',
            fontSize: '15px',
            lineHeight: '1.6',
            color: '#94a3b8',
          },
        },
        isEn
          ? 'Please check your internet connection or reload Kambo Brand TV to continue watching.'
          : 'Kagua mtandao wako au pakia upya Kambo Brand TV ili uendelee kutazama.',
      ),
      React.createElement(
        'div',
        {
          style: {
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            justifyContent: 'center',
          },
        },
        React.createElement(
          'button',
          {
            type: 'button',
            onClick: () => location.reload(),
            style: {
              minHeight: '48px',
              padding: '0 26px',
              border: '0',
              borderRadius: '12px',
              background: '#2563eb',
              color: '#fff',
              font: 'inherit',
              fontSize: '15px',
              fontWeight: '700',
              cursor: 'pointer',
              boxShadow: '0 10px 26px rgba(37,99,235,0.34)',
            },
          },
          isEn ? 'Try again' : 'Jaribu tena',
        ),
        React.createElement(
          'a',
          {
            href: '/',
            style: {
              minHeight: '48px',
              padding: '0 22px',
              border: '1px solid rgba(148,163,184,0.2)',
              borderRadius: '12px',
              background: 'rgba(255,255,255,0.04)',
              color: '#f0f6ff',
              font: 'inherit',
              fontSize: '15px',
              fontWeight: '700',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
            },
          },
          isEn ? 'Go Home' : 'Rudi Mwanzo',
        ),
      ),
    );
  }
}

Object.assign(window, {
  KamboRuntime: {
    useState,
    useEffect,
    useRef,
    createRoot,
    ErrorBoundary: KamboAppBoundary,
    html: htm.bind(React.createElement),
  },
  KamboPlayback: {
    computePlaybackAccess,
    getEffectiveDuration,
    clampPreviewTime,
    isPreviewExceeded,
    normalizeVolumeLevel,
    readCurrentDeviceVolume,
    computeDownloadProgress,
    sanitizeDownloadFilename,
  },
});
