// Use the same figure numbers as the final design document.
(() => {
  const get = id => document.getElementById('diagram-' + id);
  const list = get('select');
  const image = get('image');
  const count = list.options.length;
  function show(index) {
    list.selectedIndex = (index + count) % count;
    const option = list.options[list.selectedIndex];
    const src = 'images/diagrams/' + option.value + '.png';
    image.src = src;
    image.alt = option.text;
    get('zoom').href = get('open').href = src;
    get('caption').textContent = 'Figure ' + option.text;
    get('description').textContent = option.dataset.caption;
    get('count').textContent = (list.selectedIndex + 1) + ' of ' + count;
  }
  list.addEventListener('change', () => show(list.selectedIndex));
  get('prev').addEventListener('click', () => show(list.selectedIndex - 1));
  get('next').addEventListener('click', () => show(list.selectedIndex + 1));
  show(list.selectedIndex);
})();
