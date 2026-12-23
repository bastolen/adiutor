/**
 * @file The website's one script: makes the buttons of a carousel (`Carousel.astro`) work and shows
 * them. The row of pictures scrolls by itself; this only moves it and says which picture shows.
 */

/** How long the row has to be still before it counts as stopped at a picture, in milliseconds. */
const SETTLED_AFTER = 120;

/**
 * Makes a carousel's buttons work and shows them.
 *
 * @param carousel - The carousel's element.
 */
function start(carousel: HTMLElement): void {
  const track = carousel.querySelector<HTMLElement>('[data-track]');
  const controls = carousel.querySelector<HTMLElement>('[data-controls]');
  const position = carousel.querySelector<HTMLElement>('[data-position]');
  const pictures = [...carousel.querySelectorAll<HTMLElement>('[data-picture]')];
  const tabs = [...carousel.querySelectorAll<HTMLElement>('[data-slide]')];
  if (!track || !controls || !position) {
    return;
  }
  let current = 0;
  let settling: number | undefined;

  /**
   * Marks a picture as the one that shows.
   *
   * @param index - The picture's place in the row, from 0.
   */
  const mark = (index: number): void => {
    if (index === current) {
      return;
    }
    current = index;
    tabs.forEach((tab, place) => {
      tab.setAttribute('aria-current', String(place === index));
    });
    position.textContent = `${index + 1} of ${tabs.length}`;
  };

  /**
   * Scrolls to a picture; past either end, it goes on at the other.
   *
   * @param index - The picture's place in the row, from 0.
   */
  const show = (index: number): void => {
    const place = (index + tabs.length) % tabs.length;
    const slide = pictures[place];
    if (slide) {
      mark(place);
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const left =
        track.scrollLeft + slide.getBoundingClientRect().left - track.getBoundingClientRect().left;
      track.scrollTo({ left, behavior: still ? 'instant' : 'smooth' });
    }
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      show(index);
    });
  });
  carousel.querySelectorAll<HTMLElement>('[data-step]').forEach((button) => {
    button.addEventListener('click', () => {
      show(current + Number(button.dataset.step));
    });
  });
  track.addEventListener(
    'scroll',
    () => {
      window.clearTimeout(settling);
      settling = window.setTimeout(() => {
        mark(Math.round((track.scrollLeft / track.scrollWidth) * tabs.length));
      }, SETTLED_AFTER);
    },
    { passive: true },
  );
  controls.hidden = false;
}

document.querySelectorAll<HTMLElement>('[data-carousel]').forEach(start);
