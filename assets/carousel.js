(() => {
  const carousel = document.getElementById('heroCarousel');
  if (!carousel) return;

  const slides = Array.from(carousel.querySelectorAll('.hero-slide'));
  const dots = Array.from(carousel.querySelectorAll('[data-carousel-index]'));
  const pauseButton = carousel.querySelector('[data-carousel-pause]');
  const status = carousel.querySelector('.hero-carousel-status');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let index = 0;
  let paused = reducedMotion.matches;
  let hovering = false;
  let focused = false;
  let timer = null;

  function schedule() {
    window.clearInterval(timer);
    timer = null;
    if (!paused && !hovering && !focused && !document.hidden) {
      timer = window.setInterval(() => show(index + 1, false), 6000);
    }
    pauseButton.textContent = paused ? 'Play slideshow' : 'Pause slideshow';
    carousel.querySelector('.hero-carousel-photos').setAttribute('aria-live', paused ? 'polite' : 'off');
  }

  function show(next, manual) {
    index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => { slide.hidden = i !== index; });
    dots.forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === index)));
    if (manual) {
      paused = true;
      status.textContent = slides[index].getAttribute('aria-label');
      schedule();
    }
  }

  dots.forEach((dot, i) => dot.addEventListener('click', () => show(i, true)));
  carousel.querySelector('[data-carousel-prev]').addEventListener('click', () => show(index - 1, true));
  carousel.querySelector('[data-carousel-next]').addEventListener('click', () => show(index + 1, true));
  pauseButton.addEventListener('click', () => { paused = !paused; schedule(); });
  carousel.addEventListener('mouseenter', () => { hovering = true; schedule(); });
  carousel.addEventListener('mouseleave', () => { hovering = false; schedule(); });
  carousel.addEventListener('focusin', () => { focused = true; schedule(); });
  carousel.addEventListener('focusout', event => {
    if (!carousel.contains(event.relatedTarget)) { focused = false; schedule(); }
  });
  document.addEventListener('visibilitychange', schedule);
  reducedMotion.addEventListener('change', event => {
    if (event.matches) paused = true;
    schedule();
  });
  slides.forEach(slide => {
    const image = slide.querySelector('img');
    function photoError() {
      image.hidden = true;
      slide.querySelector('.hero-photo-error').hidden = false;
    }
    image.addEventListener('error', photoError);
    if (image.complete && image.naturalWidth === 0) photoError();
  });
  carousel.querySelector('.hero-carousel-controls').hidden = false;
  show(0, false);
  schedule();
})();
