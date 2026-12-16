const cards = document.querySelector('#cards');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const position = document.querySelector('#position');

function current() {
  return Math.round(cards.scrollLeft / cards.clientWidth);
}

function update() {
  const index = current();
  previous.disabled = index <= 0;
  next.disabled = index >= cards.children.length - 1;
  position.textContent = (index + 1) + ' / ' + cards.children.length;
}

function move(delta) {
  const index = Math.max(0, Math.min(cards.children.length - 1, current() + delta));
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  cards.scrollTo({left: index * cards.clientWidth, behavior});
}

previous.addEventListener('click', () => move(-1));
next.addEventListener('click', () => move(1));
cards.addEventListener('scroll', update, {passive:true});
new ResizeObserver(update).observe(cards);
