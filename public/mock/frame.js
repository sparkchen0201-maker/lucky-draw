// Scales each .frame (fixed native size via data-w / data-h) to fit its container width.
(function () {
  function fit() {
    document.querySelectorAll('.frame').forEach(function (f) {
      var w = +f.dataset.w, h = +f.dataset.h, box = f.parentElement;
      var avail = box.clientWidth, s = Math.min(1, avail / w);
      f.style.width = w + 'px'; f.style.height = h + 'px';
      f.style.transform = 'scale(' + s + ')'; f.style.transformOrigin = '0 0';
      box.style.height = (h * s) + 'px';
    });
  }
  window.addEventListener('resize', fit);
  document.addEventListener('DOMContentLoaded', fit);
  window.fitFrames = fit;
})();
