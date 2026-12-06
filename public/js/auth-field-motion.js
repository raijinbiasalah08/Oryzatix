/*
 * Moving rice field behind the sign-in screens.
 * Animates images/auth-bg.jpg with a WebGL wind shader: gusts roll across the
 * field, panicle tips sway more than the stems, and light shimmers with the wind.
 * Falls back to the static CSS background when WebGL is unavailable or the
 * visitor prefers reduced motion.
 */
(function () {
  'use strict';

  var shell = document.querySelector('.web-app-shell');
  var host = shell && shell.querySelector('.web-main-workspace');
  if (!shell || !host) return;

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion) return;

  var canvas = document.createElement('canvas');
  canvas.className = 'auth-field-motion';
  canvas.setAttribute('aria-hidden', 'true');
  var gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
  if (!gl) return;

  var VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    'precision mediump float;',
    'varying vec2 v;',
    'uniform sampler2D img;',
    'uniform float t;',
    'uniform vec2 scale;',   // cover-fit scale
    'uniform vec2 offset;',  // cover-fit offset
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    '  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}',
    'void main(){',
    '  vec2 uv=vec2(v.x,1.-v.y)*scale+offset;',          // image space, y down
    '  float tip=.35+.65*pow(1.-uv.y,1.2);',               // tips (higher up) sway more
    '  float n=noise(vec2(uv.x*2.5-t*.35,uv.y*1.5));',
    '  float gust=sin(t*.9-uv.x*4.-uv.y*1.5+n*3.)*.5+.5;',  // waves rolling across the field
    '  gust=gust*gust*(.6+.4*noise(vec2(t*.2,uv.y*3.)));',
    '  float flutter=sin(t*3.1+uv.x*55.+uv.y*18.+n*6.)*.5+sin(t*2.3+uv.x*23.-uv.y*9.)*.5;',
    '  vec2 d=vec2(gust*.014+flutter*.0028,(gust-.5)*.004+flutter*.0012)*tip;',
    '  vec3 base=texture2D(img,uv).rgb;',
    '  float sky=smoothstep(.72,.9,dot(base,vec3(.33)))*smoothstep(.12,.0,max(base.r,max(base.g,base.b))-min(base.r,min(base.g,base.b)));',
    '  d*=1.-sky*.85;',                                     // keep the sky calm
    '  vec3 c=texture2D(img,clamp(uv+d,.001,.999)).rgb;',
    '  c*=1.+(gust-.45)*.07*tip;',                          // light shimmer riding the gusts
    '  gl_FragColor=vec4(c,1.);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  var vs = compile(gl.VERTEX_SHADER, VERT);
  var fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return;
  var prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  var uT = gl.getUniformLocation(prog, 't');
  var uScale = gl.getUniformLocation(prog, 'scale');
  var uOffset = gl.getUniformLocation(prog, 'offset');

  var imgW = 1, imgH = 1, ready = false, running = false, raf = 0, start = performance.now();

  function fit() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    var h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    // object-fit: cover, slightly zoomed so the sway never reveals an edge
    var zoom = 1.05;
    var sa = w / h, ia = imgW / imgH;
    var sx = 1 / zoom, sy = 1 / zoom;
    if (sa > ia) sy *= ia / sa; else sx *= sa / ia;
    gl.uniform2f(uScale, sx, sy);
    gl.uniform2f(uOffset, (1 - sx) / 2, (1 - sy) / 2);
  }

  function frame(now) {
    if (!running) return;
    fit();
    gl.uniform1f(uT, (now - start) / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    raf = requestAnimationFrame(frame);
  }

  function sync() {
    var want = ready && shell.classList.contains('auth-mode') && !document.hidden;
    if (want && !running) {
      running = true;
      canvas.classList.add('is-live');
      raf = requestAnimationFrame(frame);
    } else if (!want && running) {
      running = false;
      cancelAnimationFrame(raf);
      if (!shell.classList.contains('auth-mode')) canvas.classList.remove('is-live');
    }
  }

  var img = new Image();
  img.onload = function () {
    imgW = img.naturalWidth;
    imgH = img.naturalHeight;
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    ready = true;
    sync();
  };
  img.src = (canvas.dataset.src = host.getAttribute('data-field-src') || 'images/auth-bg.jpg?v=3');

  host.insertBefore(canvas, host.firstChild);
  new MutationObserver(sync).observe(shell, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', sync);
})();
