// background.js
// Service worker: memegang semua logic keamanan (hashing, verifikasi PIN,
// state locked/unlocked, dan aksi menutup semua window saat attempt habis).

const STORAGE_KEYS = {
  PIN_HASH: 'pinHash',
  SALT: 'salt',
  LOCKED: 'locked',
  ATTEMPTS: 'attempts'
};

const MAX_ATTEMPTS = 3;
const LOCK_PAGE = 'lock.html';

// ---------------------------------------------------------------------------
// Crypto helpers (Web Crypto API - SHA-256 + salt)
// ---------------------------------------------------------------------------

function bufferToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(length = 16) {
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return bufferToHex(arr.buffer);
}

async function hashPin(pin, salt) {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bufferToHex(digest);
}

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

async function getStorage(keys) {
  return chrome.storage.local.get(keys);
}

async function setStorage(items) {
  return chrome.storage.local.set(items);
}

async function isPinConfigured() {
  const { pinHash, salt } = await getStorage([STORAGE_KEYS.PIN_HASH, STORAGE_KEYS.SALT]);
  return Boolean(pinHash && salt);
}

async function setLocked(locked) {
  await setStorage({ [STORAGE_KEYS.LOCKED]: locked });
}

async function getLocked() {
  const { locked } = await getStorage([STORAGE_KEYS.LOCKED]);
  return Boolean(locked);
}

async function getAttempts() {
  const { attempts } = await getStorage([STORAGE_KEYS.ATTEMPTS]);
  return attempts || 0;
}

async function resetAttempts() {
  await setStorage({ [STORAGE_KEYS.ATTEMPTS]: 0 });
}

async function incrementAttempts() {
  const current = await getAttempts();
  const next = current + 1;
  await setStorage({ [STORAGE_KEYS.ATTEMPTS]: next });
  return next;
}

// ---------------------------------------------------------------------------
// Window / tab helpers
// ---------------------------------------------------------------------------

async function closeAllWindows() {
  const windows = await chrome.windows.getAll({});
  for (const win of windows) {
    try {
      await chrome.windows.remove(win.id);
    } catch (err) {
      console.warn('[SoftLock] Gagal menutup window', win.id, err);
    }
  }
}

async function openLockTab() {
  const lockUrl = chrome.runtime.getURL(LOCK_PAGE);
  const existing = await chrome.tabs.query({ url: lockUrl });
  if (existing.length > 0) {
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId) {
      await chrome.windows.update(existing[0].windowId, { focused: true });
    }
    return;
  }
  await chrome.tabs.create({ url: lockUrl, active: true });
}

async function openOptionsForSetup() {
  await chrome.runtime.openOptionsPage();
}

// Guard supaya triggerLockFlow tidak dieksekusi dobel kalau dipanggil hampir
// bersamaan (mis. beberapa window terbuka sekaligus saat profile di-restore).
// Tanpa ini, dua pemanggil bisa sama-sama lolos pengecekan async sebelum
// salah satunya sempat menyelesaikan openLockTab() -> jadi 2 tab lock.html.
let lockFlowInFlight = null;

async function triggerLockFlow() {
  if (lockFlowInFlight) return lockFlowInFlight;

  lockFlowInFlight = (async () => {
    const configured = await isPinConfigured();
    await setLocked(true);
    await resetAttempts();
    if (configured) {
      await openLockTab();
    } else {
      // Belum ada PIN sama sekali -> arahkan ke setup dulu.
      await openOptionsForSetup();
    }
  })();

  try {
    await lockFlowInFlight;
  } finally {
    lockFlowInFlight = null;
  }
}

// ---------------------------------------------------------------------------
// Lifecycle: locked = true setiap kali profile Chrome baru dibuka
// ---------------------------------------------------------------------------
//
// PENTING: chrome.runtime.onStartup TIDAK selalu fire. Event ini hanya jalan
// kalau browser benar-benar start dari kondisi tertutup total. Kalau Chrome
// masih hidup di background (mis. setting "Continue running background apps
// when Google Chrome is closed" aktif), atau profile sudah berjalan lalu
// window-nya dibuka lagi, onStartup tidak ter-trigger sama sekali.
//
// Solusinya: chrome.windows.onCreated, yang SELALU fire setiap kali window
// baru benar-benar muncul untuk profile ini -- termasuk kasus di atas.
// Dikombinasikan dengan flag sessionActive (chrome.storage.session, otomatis
// hilang saat browser benar-benar ditutup) supaya tidak re-lock setiap kali
// user cuma buka window baru dalam sesi yang sama.

const SESSION_KEYS = { SESSION_ACTIVE: 'sessionActive' };

async function markSessionActive() {
  await chrome.storage.session.set({ [SESSION_KEYS.SESSION_ACTIVE]: true });
}

async function isSessionActive() {
  const result = await chrome.storage.session.get([SESSION_KEYS.SESSION_ACTIVE]);
  return Boolean(result.sessionActive);
}

// Guard kedua: memoize promise inisialisasi sesi itu sendiri. Kalau
// onInstalled/onStartup/windows.onCreated semua fire dalam rentang waktu
// yang berdekatan (skenario paling umum penyebab tab dobel), semuanya akan
// menunggu promise YANG SAMA alih-alih masing-masing menjalankan
// isSessionActive() -> markSessionActive() -> triggerLockFlow() secara
// terpisah dan saling serobot.
let sessionInitPromise = null;

function ensureLockedForNewSession() {
  if (!sessionInitPromise) {
    sessionInitPromise = (async () => {
      const active = await isSessionActive();
      if (active) return;
      await markSessionActive();
      await triggerLockFlow();
    })();
  }
  return sessionInitPromise;
}

chrome.runtime.onInstalled.addListener(() => {
  ensureLockedForNewSession();
});

chrome.runtime.onStartup.addListener(() => {
  ensureLockedForNewSession();
});

// Fallback utama yang menjamin lock aktif saat profile benar-benar dibuka,
// terlepas dari apakah onStartup fire atau tidak.
chrome.windows.onCreated.addListener((window) => {
  if (window.type !== 'normal') return;
  ensureLockedForNewSession();
});

// "Lock Now": klik icon extension -> langsung locked lagi (tidak terikat sessionActive)
chrome.action.onClicked.addListener(() => {
  triggerLockFlow();
});

// ---------------------------------------------------------------------------
// Messaging (dipakai oleh lock.js, options.js, content.js)
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message).then(sendResponse);
  return true; // keep the message channel open untuk response async
});

async function handleMessage(message) {
  switch (message?.type) {
    case 'GET_STATUS': {
      const locked = await getLocked();
      const configured = await isPinConfigured();
      const attempts = await getAttempts();
      return { locked, configured, attempts, maxAttempts: MAX_ATTEMPTS };
    }

    case 'SETUP_PIN': {
      const { pin } = message;
      if (!pin || pin.length < 4) {
        return { success: false, error: 'PIN minimal 4 karakter.' };
      }
      const salt = generateSalt();
      const pinHash = await hashPin(pin, salt);
      await setStorage({ [STORAGE_KEYS.SALT]: salt, [STORAGE_KEYS.PIN_HASH]: pinHash });
      await resetAttempts();
      await setLocked(false);
      return { success: true };
    }

    case 'CHANGE_PIN': {
      const { oldPin, newPin } = message;
      const { pinHash, salt } = await getStorage([STORAGE_KEYS.PIN_HASH, STORAGE_KEYS.SALT]);
      if (!pinHash || !salt) {
        return { success: false, error: 'PIN belum diset. Gunakan setup PIN dulu.' };
      }
      const oldHash = await hashPin(oldPin, salt);
      if (oldHash !== pinHash) {
        // Samakan perlakuan dengan VERIFY_PIN: batasi percobaan tebak PIN lama
        // supaya form "Ganti PIN" tidak jadi celah brute-force tanpa limit.
        const attempts = await incrementAttempts();
        const remaining = Math.max(MAX_ATTEMPTS - attempts, 0);
        if (attempts >= MAX_ATTEMPTS) {
          await closeAllWindows();
          return { success: false, error: 'Batas percobaan terlampaui. Menutup semua window...', remaining: 0 };
        }
        return { success: false, error: `PIN lama salah. Sisa percobaan: ${remaining}.`, remaining };
      }
      await resetAttempts();
      if (!newPin || newPin.length < 4) {
        return { success: false, error: 'PIN baru minimal 4 karakter.' };
      }
      const newSalt = generateSalt();
      const newHash = await hashPin(newPin, newSalt);
      await setStorage({ [STORAGE_KEYS.SALT]: newSalt, [STORAGE_KEYS.PIN_HASH]: newHash });
      return { success: true };
    }

    case 'VERIFY_PIN': {
      const { pin } = message;
      const { pinHash, salt } = await getStorage([STORAGE_KEYS.PIN_HASH, STORAGE_KEYS.SALT]);
      if (!pinHash || !salt) {
        return { success: false, error: 'PIN belum dikonfigurasi.', locked: true };
      }
      const candidateHash = await hashPin(pin, salt);
      if (candidateHash === pinHash) {
        await setLocked(false);
        await resetAttempts();
        return { success: true };
      }
      const attempts = await incrementAttempts();
      const remaining = Math.max(MAX_ATTEMPTS - attempts, 0);
      if (attempts >= MAX_ATTEMPTS) {
        await closeAllWindows();
        return {
          success: false,
          error: 'Batas percobaan terlampaui. Menutup semua window...',
          locked: true,
          remaining: 0
        };
      }
      return {
        success: false,
        error: `PIN salah. Sisa percobaan: ${remaining}.`,
        locked: true,
        remaining
      };
    }

    case 'LOCK_NOW': {
      await triggerLockFlow();
      return { success: true };
    }

    case 'OPEN_OPTIONS': {
      await chrome.runtime.openOptionsPage();
      return { success: true };
    }

    default:
      return { success: false, error: 'Unknown message type' };
  }
}
