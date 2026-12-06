/* Oryzatix opening animation. Runs right after <body> opens, before the app paints.
   Plays once per browser tab session; tap anywhere to skip. */
(function () {
  var KEY = 'oryIntroSeen';
  var intro = document.getElementById('oryIntro');
  if (!intro) return;

  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (seen || reduce) { intro.remove(); return; }
  try { sessionStorage.setItem(KEY, '1'); } catch (e) {}

  var word = intro.querySelector('.oi-word');
  word.innerHTML = 'Oryzatix'.split('').map(function (c, i) {
    return '<span class="' + (c === 'x' ? 'oi-x' : '') + '" style="animation-delay:' + (2.3 + i * 0.055).toFixed(3) + 's">' + c + '</span>';
  }).join('');

  for (var i = 0; i < 18; i++) {
    var g = document.createElement('span');
    g.className = 'oi-grain';
    g.style.left = (5 + Math.random() * 90) + '%';
    g.style.top = (40 + Math.random() * 55) + '%';
    g.style.setProperty('--r', (Math.random() * 180) + 'deg');
    g.style.setProperty('--dx', (Math.random() * 80 - 40) + 'px');
    g.style.animationDelay = (0.4 + Math.random() * 1.8) + 's';
    intro.insertBefore(g, intro.firstChild);
  }

  var done = false;
  function finish() {
    if (done) return;
    done = true;
    intro.classList.add('is-out');
    setTimeout(function () { intro.remove(); }, 800);
  }
  intro.addEventListener('click', finish);
  setTimeout(finish, 3900);
})();
