// lock.js
// Halaman ini hanya mengirim PIN mentah ke background melalui message passing.
// Semua hashing & pembandingan hash terjadi di background.js (background.js
// yang memegang salt dan pinHash tersimpan) - lock.js tidak pernah menyentuh
// nilai hash tersimpan secara langsung.

const form = document.getElementById('lock-form');
const pinInput = document.getElementById('pin-input');
const errorMsg = document.getElementById('error-msg');
const attemptsMsg = document.getElementById('attempts-msg');
const submitBtn = document.getElementById('submit-btn');
const setupHint = document.getElementById('setup-hint');
const openOptionsBtn = document.getElementById('open-options-btn');
const quickOptionsBtn = document.getElementById('quick-options-btn');
const subtitle = document.getElementById('subtitle');

function showError(text) {
  errorMsg.textContent = text;
  errorMsg.classList.remove('hidden');
}

function clearError() {
  errorMsg.classList.add('hidden');
  errorMsg.textContent = '';
}

function closeThisTab() {
  chrome.tabs.getCurrent((tab) => {
    if (tab && tab.id !== undefined) {
      chrome.tabs.remove(tab.id);
    } else {
      window.location.href = 'chrome://newtab';
    }
  });
}

async function init() {
  const status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });

  if (!status.configured) {
    form.classList.add('hidden');
    subtitle.classList.add('hidden');
    quickOptionsBtn.classList.add('hidden');
    setupHint.classList.remove('hidden');
    return;
  }

  if (!status.locked) {
    // Sudah unlocked (mis. tab lock ini dibuka manual), tidak perlu menahan tab.
    subtitle.textContent = 'Sesi sudah unlocked.';
    closeThisTab();
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();
  const pin = pinInput.value.trim();
  if (!pin) return;

  submitBtn.disabled = true;
  const result = await chrome.runtime.sendMessage({ type: 'VERIFY_PIN', pin });
  submitBtn.disabled = false;
  pinInput.value = '';

  if (result.success) {
    closeThisTab();
    return;
  }

  showError(result.error || 'PIN salah.');
  if (result.remaining !== undefined && result.remaining > 0) {
    attemptsMsg.textContent = `Sisa percobaan: ${result.remaining}`;
    attemptsMsg.classList.remove('hidden');
  } else {
    attemptsMsg.classList.add('hidden');
  }
});

openOptionsBtn.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

quickOptionsBtn.addEventListener('click', () => {
  // Membuka halaman Options tetap aman: mengubah PIN di sana tetap butuh
  // PIN lama yang benar (dan tunduk pada limit percobaan yang sama).
  chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
});

init();
