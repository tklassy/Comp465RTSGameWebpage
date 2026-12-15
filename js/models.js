// Enhance the static lists without loading any 3D data on this page.
(() => {
  const search = document.querySelector('#find-model');
  const clear = document.querySelector('#clear-model');
  const status = document.querySelector('#matches');
  const links = document.querySelector('.library-links');
  const collections = document.querySelectorAll('.collection');
  const lists = document.querySelectorAll('.inventory');
  const headings = new Map();
  const normalize = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
  let beforeSearch;

  for (const row of document.querySelectorAll('.inventory li')) {
    headings.set(row, [
      row.closest('article').querySelector('h3').textContent,
      row.closest('details').querySelector('summary').textContent.match(/^Browse \d+ (.+)$/)?.[1] || '',
      row.closest('.model-group').querySelector('h4').textContent,
      row.textContent, row.dataset.key
    ].map(normalize).join(' '));
  }

  function filter() {
    const words = search.value.toLowerCase().match(/[a-z0-9]+/g) || [];
    const active = words.length > 0;
    if (active && !beforeSearch) {
      beforeSearch = new Set([...lists].filter(list => list.open));
    }
    let matches = 0;
    for (const [row, text] of headings) {
      row.hidden = !words.every(word => text.includes(word));
      if (!row.hidden) matches++;
    }
    for (const group of document.querySelectorAll('.model-group')) {
      group.hidden = !group.querySelector('li:not([hidden])');
    }
    for (const list of lists) {
      const summary = list.querySelector('summary');
      const count = list.querySelectorAll('li:not([hidden])').length;
      summary.dataset.full ||= summary.textContent;
      summary.textContent = active
        ? summary.dataset.full + ' · ' + count + (count === 1 ? ' match' : ' matches')
        : summary.dataset.full;
      list.hidden = !count;
      if (active) list.open = !!count;
      else if (beforeSearch) list.open = beforeSearch.has(list);
    }
    if (!active) beforeSearch = null;
    for (const card of collections) {
      card.hidden = !card.querySelector('.inventory:not([hidden])');
    }
    for (const section of document.querySelectorAll('.collections')) {
      section.hidden = !section.querySelector('article:not([hidden])');
    }
    for (const el of document.querySelectorAll('.references, .yard, .yard + p')) {
      el.hidden = active;
    }
    document.querySelector('main').classList.toggle('searching', active);
    links.hidden = active;
    status.hidden = !active;
    clear.hidden = !active;
    status.textContent = matches
      ? matches + (matches === 1 ? ' matching entry' : ' matching entries')
      : 'No matching models. Try a different name, category or map.';
  }

  search.closest('.library-search').hidden = false;
  search.addEventListener('input', filter);
  clear.addEventListener('click', () => {
    search.value = '';
    filter();
    search.focus();
  });
  window.addEventListener('pageshow', filter);
})();
