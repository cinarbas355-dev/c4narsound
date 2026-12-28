// Keep the basic screens clickable if a browser blocks ES modules (for example, file://).
window.addEventListener('DOMContentLoaded', () => {
  window.setTimeout(() => {
    if (window.yankiAppReady) return;

    const screenIds = ['homeScreen', 'playScreen', 'settingsScreen', 'customizeScreen'];
    const showScreen = name => {
      for (const id of screenIds) document.getElementById(id)?.classList.toggle('hidden', id !== `${name}Screen`);
      document.body.classList.remove('in-session');
    };
    const setStatus = message => {
      const status = document.getElementById('homeStatus');
      if (!status) return;
      status.className = 'inline-status menu-status error';
      status.lastElementChild.textContent = message;
    };

    document.querySelectorAll('[data-screen]').forEach(button => button.addEventListener('click', () => showScreen(button.dataset.screen)));
    document.getElementById('playerName')?.addEventListener('input', event => {
      const name = event.target.value.slice(0, 18);
      const customizeName = document.getElementById('appearanceName');
      if (customizeName) customizeName.value = name;
      try { localStorage.setItem('yanki-oyuncu-adi', name); } catch {}
    });
    document.getElementById('createRoom')?.addEventListener('click', () => setStatus('Oda için oyunu localhost veya HTTPS üzerinden aç.'));
    document.getElementById('joinRoom')?.addEventListener('click', () => setStatus('Odaya katılmak için oyunu localhost veya HTTPS üzerinden aç.'));
    document.getElementById('toggleFullscreen')?.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else document.documentElement.requestFullscreen?.().catch(() => {});
    });
    document.getElementById('soundVolume')?.addEventListener('input', event => {
      const label = document.getElementById('volumeValue');
      if (label) label.textContent = `${event.target.value}%`;
    });
  }, 500);
});
