(() => {
  'use strict';

  const get = id => document.getElementById(id);
  const brand = get('branding');
  const layout = get('layout');
  const tone = get('tone');
  const logo = get('logo');
  const stage = logo.closest('button');
  const embeddedLogos = null;

  function variation(name) {
    const filename = name + '-' + tone.value + '.svg';
    const label = [...layout.options].find(o => o.value === name).text;
    return {
      key: 'logo',
      src: embeddedLogos ? embeddedLogos[filename] : 'images/branding/logos/' + filename,
      title: label + ' · ' + tone.selectedOptions[0].text,
      alt: 'Sustainment Protocol ' + label.toLowerCase() + ' logo, ' + tone.selectedOptions[0].text.toLowerCase()
    };
  }
  function updateLogo() {
    const design = variation(layout.value);
    logo.src = design.src;
    logo.alt = design.alt;
    stage.dataset.tone = tone.value;
    stage.dataset.layout = layout.value;
    stage.setAttribute('aria-label','Enlarge logo. ' + design.title);
  }
  for (const field of [layout, tone]) field.addEventListener('change', updateLogo);
  updateLogo();

  const picker = brand.querySelector('.art-picker');
  const groups = [...picker.querySelectorAll('button')];
  function pick(selected) {
    for (const button of groups) {
      const visible = selected === button;
      button.setAttribute('aria-pressed', String(visible));
      get(button.getAttribute('aria-controls')).hidden = !visible;
    }
  }
  for (const button of groups) button.addEventListener('click', () => pick(button));
  pick(groups[0]);
  picker.hidden = false;

  const dialog = get('art-viewer');
  const enlarged = get('art-image');
  const footer = dialog.querySelector('.window-foot');
  let list = [], current = 0;
  function display(index) {
    current = (index + list.length) % list.length;
    const item = list[current];
    get('art-name').textContent = item.title;
    enlarged.parentElement.dataset.art = item.key;
    enlarged.parentElement.dataset.tone = item.key === 'logo' ? tone.value : '';
    enlarged.src = item.src;
    enlarged.alt = item.alt;
    footer.hidden = list.length < 2;
    get('art-position').textContent = (current + 1) + ' / ' + list.length;
  }
  function showArt(button) {
    if (button === stage) {
      list = [...layout.options].map(option => variation(option.value));
      display(layout.selectedIndex);
    } else {
      const collection = button.closest('.art-grid');
      const items = collection ? [...collection.querySelectorAll('.zoom-art')] : [button];
      list = items.map(item => ({
        key: item.dataset.art,
        title: item.dataset.title,
        src: item.querySelector('img').src,
        alt: item.querySelector('img').alt
      }));
      display(items.indexOf(button));
    }
    dialog.showModal();
    document.documentElement.classList.add('viewing-art');
  }
  for (const button of brand.querySelectorAll('.zoom-art')) {
    button.addEventListener('click', () => showArt(button));
  }
  get('close-art').addEventListener('click', () => dialog.close());
  get('previous-art').addEventListener('click', () => display(current - 1));
  get('next-art').addEventListener('click', () => display(current + 1));
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      display(current + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('viewing-art');
    enlarged.removeAttribute('src');
    list = [];
  });
  const manual = get('manual-copy');
  const status = get('copy-status');
  const hint = status.textContent;
  let resetTimer;
  for (const button of brand.querySelectorAll('.swatch')) {
    button.addEventListener('click', async () => {
      clearTimeout(resetTimer);
      brand.querySelector('.copied')?.classList.remove('copied');
      const hex = button.dataset.hex;
      manual.hidden = true;
      let copied = false;
      try {
        await navigator.clipboard.writeText(hex);
        copied = true;
      } catch {
        manual.value = hex;
        manual.hidden = false;
        manual.focus({preventScroll:true});
        manual.select();
        try { copied = document.execCommand('copy'); } catch {}
        if (copied) { manual.hidden = true; button.focus({preventScroll:true}); }
      }
      if (!copied) {
        status.textContent = 'Copy the selected code below.';
        return;
      }
      button.classList.add('copied');
      status.textContent = button.querySelector('.hue').textContent + ' copied · ' + hex;
      resetTimer = setTimeout(() => {
        status.textContent = hint;
        button.classList.remove('copied');
      }, 2400);
    });
  }
})();
