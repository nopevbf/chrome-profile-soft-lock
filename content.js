// content.js
// Menampilkan overlay blocking penuh di halaman http/https selama status locked.
// Overlay ini mencegah klik ke halaman di belakangnya (soft lock, bukan sandbox OS).

(function () {
  const OVERLAY_ID = '__softlock_overlay__';
  const STYLE_ID = '__softlock_style__';

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        background: rgba(10, 10, 15, 0.96);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #f5f5f5;
        font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
        pointer-events: auto;
      }
      #${OVERLAY_ID} .__softlock_box__ {
        max-width: 420px;
        text-align: center;
        padding: 32px;
        border-radius: 16px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.12);
      }
      #${OVERLAY_ID} .__softlock_icon__ {
        font-size: 40px;
        margin-bottom: 12px;
      }
      #${OVERLAY_ID} h1 {
        font-size: 20px;
        margin: 0 0 8px;
      }
      #${OVERLAY_ID} p {
        font-size: 14px;
        opacity: 0.8;
        margin: 0 0 20px;
        line-height: 1.5;
      }
      #${OVERLAY_ID} button {
        padding: 10px 20px;
        border-radius: 8px;
        border: none;
        background: #4f7cff;
        color: white;
        font-size: 14px;
        cursor: pointer;
      }
      #${OVERLAY_ID} button:hover {
        background: #3b64e0;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function createOverlay() {
    if (document.getElementById(OVERLAY_ID)) return;
    injectStyles();

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.innerHTML = `
      <div class="__softlock_box__">
        <div class="__softlock_icon__">🔒</div>
        <h1>Sesi Terkunci</h1>
        <p>Browser profile ini sedang dalam mode soft lock. Masukkan PIN pada halaman lock untuk melanjutkan browsing.</p>
        <button id="__softlock_open_btn__" type="button">Buka Halaman Lock</button>
      </div>
    `;

    document.documentElement.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';

    const btn = overlay.querySelector('#__softlock_open_btn__');
    btn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'LOCK_NOW' });
    });

    // Cegah klik/keydown menembus ke halaman di belakang overlay.
    overlay.addEventListener('click', (e) => e.stopPropagation());
    overlay.addEventListener('keydown', (e) => e.stopPropagation());
  }

  function removeOverlay() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) overlay.remove();
    document.documentElement.style.overflow = '';
  }

  function applyLockState(locked) {
    if (locked) {
      createOverlay();
    } else {
      removeOverlay();
    }
  }

  function init() {
    chrome.storage.local.get(['locked'], (result) => {
      applyLockState(Boolean(result.locked));
    });
  }

  // Reaktif terhadap perubahan status locked dari background/lock.js
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'locked' in changes) {
      applyLockState(Boolean(changes.locked.newValue));
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
