// Compare short samples before and after enabling the two CSS animations.
// No frame loop once the check finishes. The static cover works without JS.
(() => {
  const lake = document.querySelector('.lake');
  const toggle = document.querySelector('.motion-toggle');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  if (!('IntersectionObserver' in window) || !reduced.addEventListener ||
      navigator.connection?.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2)) return;

  let visible = false, paused = false, slow = false, checked = false, frame = 0;
  function sample(done) {
    let prev;
    const gaps = [];
    function measure(now) {
      if (prev !== undefined) gaps.push(now - prev);
      prev = now;
      if (gaps.length < 36) {
        frame = requestAnimationFrame(measure);
      } else {
        const mean = (now - start) / gaps.length;
        gaps.sort((a,b) => a-b);
        done({mean, median:gaps[18], p90:gaps[32]});
      }
    }
    let start;
    frame = requestAnimationFrame(now => {start = now; measure(now)});
  }
  function update() {
    cancelAnimationFrame(frame);
    const eligible = visible && !document.hidden && !reduced.matches && !slow;
    toggle.hidden = !eligible || !checked;
    lake.classList.toggle('active',eligible && checked && !paused);
    if (!eligible || checked) return;
    sample(before => {
      if (before.mean > 19 || before.p90 > 22) {slow = true; return}
      lake.classList.add('active');
      sample(after => {
        slow = after.mean > Math.min(19, before.mean * 1.08) ||
               after.p90 > before.median * 1.35;
        checked = true;
        update();
      });
    });
  }
  toggle.addEventListener('click', () => {
    paused = !paused;
    toggle.textContent = paused ? '▷' : 'Ⅱ';
    toggle.setAttribute('aria-label', paused ? 'Play lake animation' : 'Pause lake animation');
    update();
  });
  reduced.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);
  new IntersectionObserver(entries => {
    visible = entries[entries.length-1].intersectionRatio >= .8;
    update();
  }, {threshold:[.8]}).observe(lake);
})();
