(function () {
  'use strict';

  var INTERVAL_MS = 60 * 1000; // Every 1 minute
  var COOLDOWN_MS = 30 * 1000; // Deduplicate rapid focus/visibility/multi-tab pings
  var STORAGE_KEY = 'kambo-last-keepalive-ping';
  var ENDPOINT = '/api/health';

  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (window.__kamboKeepAliveStarted) return;
  window.__kamboKeepAliveStarted = true;

  var inFlight = false;
  var timerId = null;

  function readLastPing() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      var parsed = Number(raw);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch (_err) {
      return 0;
    }
  }

  function writeLastPing(ts) {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(ts));
    } catch (_err) {
      // Ignore storage restrictions
    }
  }

  function pingServer(force) {
    if (inFlight) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    var now = Date.now();
    var last = readLastPing();
    if (!force && last > 0 && now >= last && now - last < COOLDOWN_MS) {
      return;
    }

    inFlight = true;
    writeLastPing(now);

    var url = ENDPOINT + '?t=' + now;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var timeoutId = controller
      ? window.setTimeout(function () {
          try {
            controller.abort();
          } catch (_e) {}
        }, 10000)
      : null;

    fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      keepalive: true,
      signal: controller ? controller.signal : undefined,
      headers: {
        Accept: 'application/json',
      },
    })
      .then(function () {
        writeLastPing(Date.now());
      })
      .catch(function () {
        // Silent failure: retry on next 1-minute tick or online/focus event
      })
      .finally(function () {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        inFlight = false;
      });
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      pingServer(false);
    }
  }

  function onOnlineOrFocus() {
    pingServer(false);
  }

  function start() {
    pingServer(true);
    timerId = window.setInterval(function () {
      pingServer(false);
    }, INTERVAL_MS);

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onOnlineOrFocus);
    window.addEventListener('online', onOnlineOrFocus);
  }

  function stop() {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('focus', onOnlineOrFocus);
    window.removeEventListener('online', onOnlineOrFocus);
    window.__kamboKeepAliveStarted = false;
  }

  window.KamboKeepAlive = {
    intervalMs: INTERVAL_MS,
    endpoint: ENDPOINT,
    pingNow: function () {
      pingServer(true);
    },
    stop: stop,
  };

  start();
})();
