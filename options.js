// options.js
// Sama seperti lock.js, halaman ini hanya mengirim PIN mentah ke background.
// Hashing (SHA-256 + salt) dan penyimpanan hash sepenuhnya ditangani background.js.

const setupSection = document.getElementById('setup-section');
const changeSection = document.getElementById('change-section');
const setupForm = document.getElementById('setup-form');
const changeForm = document.getElementById('change-form');
const statusMsg = document.getElementById('status-msg');
const pinStatusBadge = document.getElementById('pin-status-badge');

function showStatus(text, isError = false) {
  statusMsg.textContent = text;
  statusMsg.classList.remove('hidden');
  statusMsg.classList.toggle('error', isError);
  statusMsg.classList.toggle('success', !isError);
}

function renderPinStatusBadge(configured) {
  pinStatusBadge.textContent = configured
    ? '🔒 PIN sudah diatur — gunakan form di bawah untuk menggantinya'
    : '⚠️ PIN belum diatur — atur PIN baru di bawah ini';
  pinStatusBadge.classList.remove('hidden');
  pinStatusBadge.classList.toggle('configured', configured);
  pinStatusBadge.classList.toggle('not-configured', !configured);
}

async function init() {
  const status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  renderPinStatusBadge(status.configured);
  if (status.configured) {
    changeSection.classList.remove('hidden');
  } else {
    setupSection.classList.remove('hidden');
  }
}

setupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = document.getElementById('setup-pin').value;
  const confirmPin = document.getElementById('setup-pin-confirm').value;

  if (pin !== confirmPin) {
    showStatus('Konfirmasi PIN tidak cocok.', true);
    return;
  }

  const result = await chrome.runtime.sendMessage({ type: 'SETUP_PIN', pin });
  if (result.success) {
    showStatus('PIN berhasil dibuat. Session sekarang unlocked.');
    setupSection.classList.add('hidden');
    changeSection.classList.remove('hidden');
    renderPinStatusBadge(true);
    setupForm.reset();
  } else {
    showStatus(result.error || 'Gagal menyimpan PIN.', true);
  }
});

changeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const oldPin = document.getElementById('old-pin').value;
  const newPin = document.getElementById('new-pin').value;
  const newPinConfirm = document.getElementById('new-pin-confirm').value;

  if (newPin !== newPinConfirm) {
    showStatus('Konfirmasi PIN baru tidak cocok.', true);
    return;
  }

  const result = await chrome.runtime.sendMessage({ type: 'CHANGE_PIN', oldPin, newPin });
  if (result.success) {
    showStatus('PIN berhasil diperbarui.');
    changeForm.reset();
  } else {
    showStatus(result.error || 'Gagal memperbarui PIN.', true);
  }
});

init();
