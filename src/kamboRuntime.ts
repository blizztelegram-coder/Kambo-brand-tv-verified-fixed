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
    return React.createElement(
      'main',
      {
        role: 'alert',
        style: {
          minHeight: '100dvh',
          display: 'grid',
          placeContent: 'center',
          gap: '14px',
          padding: '24px',
          textAlign: 'center',
          background: '#040714',
          color: '#fff',
          fontFamily: 'system-ui, sans-serif',
        },
      },
      React.createElement('h1', null, 'Kambo Brand TV'),
      React.createElement('p', null, 'App imepata hitilafu / Something went wrong. Tafadhali jaribu tena / Please try again.'),
      React.createElement(
        'button',
        {
          type: 'button',
          onClick: () => location.reload(),
          style: {
            minHeight: '44px',
            padding: '0 20px',
            border: '0',
            borderRadius: '12px',
            background: '#2563eb',
            color: '#fff',
            font: 'inherit',
            fontWeight: '700',
          },
        },
        'Jaribu tena / Try again',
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
