(() => {
  const poster = document.getElementById('studio-trailer-open');
  const container = document.getElementById('studio-video');
  const close = document.getElementById('studio-trailer-close');
  const status = document.getElementById('studio-video-status');
  const menu = document.getElementById('screen-menu');
  const homepage = document.getElementById('game-list-view');
  if (!poster || !container || !close || !status || !menu || !homepage) {
    console.error('Studio trailer controls are missing from the homepage.');
    return;
  }

  let player = null;
  let timeout = null;

  function closePlayer(restoreFocus = false) {
    if (!player) return;
    clearTimeout(timeout);
    player.remove();
    player = null;
    poster.hidden = false;
    close.hidden = true;
    status.textContent = '';
    if (restoreFocus) poster.focus();
  }

  poster.addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (player) return;
    const iframe = document.createElement('iframe');
    iframe.title = 'Scoundrel - The Last Draw | Official Cinematic Trailer | Hobby Studio';
    iframe.width = '1280';
    iframe.height = '720';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow = 'encrypted-media; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.addEventListener('load', () => {
      if (player !== iframe) return;
      clearTimeout(timeout);
      status.textContent = 'YouTube player opened. Press Play to watch; if playback is unavailable, use Watch on YouTube.';
    });
    iframe.addEventListener('error', () => {
      if (player !== iframe) return;
      clearTimeout(timeout);
      console.error('The Scoundrel YouTube player could not load.');
      status.textContent = 'The player could not load. Use Watch on YouTube, or close the player and try again.';
    });
    iframe.src = 'https://www.youtube-nocookie.com/embed/5glgiBddF-k?autoplay=0';
    player = iframe;
    poster.hidden = true;
    close.hidden = false;
    status.textContent = 'Opening YouTube player...';
    timeout = setTimeout(() => {
      if (player !== iframe) return;
      console.warn('The Scoundrel YouTube player is taking longer than expected to load.');
      status.textContent = 'The player is taking longer than expected. You can use Watch on YouTube instead.';
    }, 15000);
    container.append(iframe);
    iframe.focus();
  });

  close.addEventListener('click', event => {
    event.preventDefault();
    closePlayer(true);
  });

  const observer = new MutationObserver(() => {
    if (!menu.classList.contains('active') || !menu.classList.contains('home-active') ||
        homepage.style.display === 'none') {
      closePlayer();
    }
  });
  observer.observe(menu, { attributes: true, attributeFilter: ['class'] });
  observer.observe(homepage, { attributes: true, attributeFilter: ['style'] });
})();
