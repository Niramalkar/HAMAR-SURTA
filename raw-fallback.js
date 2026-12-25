(function () {
  var timer = setTimeout(function () {
    if (window.__HAMAR_SURTA_MOUNTED__) return;
    var root = document.getElementById('root');
    if (root && root.children.length > 0) return;
    fetch('./docs/index.html', { cache: 'no-store' })
      .then(function (resp) {
        if (resp.ok) {
          var target = './docs/' + (window.location.search || '') + (window.location.hash || '');
          window.location.replace(target);
        } else {
          throw new Error('docs_missing');
        }
      })
      .catch(function () {
        if (root) {
          var wrap = document.createElement('div');
          wrap.setAttribute(
            'style',
            'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:sans-serif;background:#FAF6F0;color:#11141B;text-align:center;'
          );
          var card = document.createElement('div');
          card.setAttribute(
            'style',
            'max-width:460px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;'
          );
          var h2 = document.createElement('h2');
          h2.setAttribute('style', 'margin:0 0 10px;font-size:18px;');
          h2.textContent = 'हमर सुरता — GitHub Pages सेटअप';
          var p = document.createElement('p');
          p.setAttribute('style', 'margin:0;font-size:14px;color:#475569;line-height:1.6;');
          p.textContent =
            'GitHub Repository की Settings → Pages में Source को GitHub Actions या Deploy from a branch (main → /docs) पर सेट करें।';
          card.appendChild(h2);
          card.appendChild(p);
          wrap.appendChild(card);
          root.innerHTML = '';
          root.appendChild(wrap);
        }
      });
  }, 1800);
  window.addEventListener('DOMContentLoaded', function () {
    if (window.__HAMAR_SURTA_MOUNTED__) clearTimeout(timer);
  });
})();
