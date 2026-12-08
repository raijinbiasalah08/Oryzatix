/* Oryzatix opening animation — Living Leaf & Optical Lens.
   Runs immediately after <body> opens, before the app paints.
   Plays once per browser tab session; click/tap or press Esc to skip. */
(function () {
  'use strict';

  var KEY = 'oryIntroSeen';
  var DURATION = 5.0;
  var intro = document.getElementById('oryIntro');
  if (!intro) return;

  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (seen || reduce) {
    intro.remove();
    return;
  }
  try { sessionStorage.setItem(KEY, '1'); } catch (e) {}

  var canvas = intro.querySelector('.oi-canvas');
  var logoImg = intro.querySelector('.oi-logo-src');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (!ctx) {
    intro.remove();
    return;
  }

  var done = false;
  var skipping = false;
  var rafId = 0;
  var startNow = 0;

  function clamp(v, a, b) {
    if (a === undefined) a = 0;
    if (b === undefined) b = 1;
    return Math.max(a, Math.min(b, v));
  }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function invLerp(a, b, v) { return clamp((v - a) / (b - a), 0, 1); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeInCubic(x) { return x * x * x; }
  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }
  function easeOutQuart(x) { return 1 - Math.pow(1 - x, 4); }
  function spring(x, stiffness, damping) {
    stiffness = stiffness || 13.0;
    damping = damping || 5.2;
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var raw = 1 - Math.exp(-damping * x) * Math.cos(stiffness * x);
    var end = 1 - Math.exp(-damping) * Math.cos(stiffness);
    return raw / end;
  }

  function roundRectPath(c, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  function drawLogo(c, cx, cy, size) {
    if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
      c.drawImage(logoImg, cx - size / 2, cy - size / 2, size, size);
      return;
    }
    c.save();
    c.translate(cx, cy);
    var r = size * 0.42;
    c.strokeStyle = '#087443';
    c.lineWidth = size * 0.065;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(0, 0, r, 0.3, Math.PI * 1.9);
    c.stroke();
    c.restore();
  }

  function fitCanvas() {
    var w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 360);
    var h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 640);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = Math.round(w * dpr);
    var ch = Math.round(h * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    return { w: w, h: h, dpr: dpr };
  }

  function leafPoint(u, cx, cy, spanX, spanY) {
    var x0 = cx - spanX * 0.56, y0 = cy + spanY * 0.52;
    var x1 = cx - spanX * 0.05, y1 = cy - spanY * 0.06;
    var x2 = cx + spanX * 0.54, y2 = cy - spanY * 0.48;
    var omt = 1 - u;
    var x = omt * omt * x0 + 2 * omt * u * x1 + u * u * x2;
    var y = omt * omt * y0 + 2 * omt * u * y1 + u * u * y2;
    var tx = 2 * omt * (x1 - x0) + 2 * u * (x2 - x1);
    var ty = 2 * omt * (y1 - y0) + 2 * u * (y2 - y1);
    var len = Math.hypot(tx, ty) || 1;
    return { x: x, y: y, nx: -ty / len, ny: tx / len, ang: Math.atan2(ty, tx) };
  }

  function leafHalfWidth(u, maxHalfW) {
    return Math.sin(Math.pow(clamp(u, 0, 1), 0.78) * Math.PI) * maxHalfW;
  }

  var LESIONS = [
    { u: 0.34, off: -0.22, rx: 11.5, ry: 3.8, tLock: 1.78 },
    { u: 0.52, off:  0.18, rx: 13.0, ry: 4.3, tLock: 2.12 },
    { u: 0.67, off: -0.14, rx: 10.0, ry: 3.4, tLock: 2.42 }
  ];

  function drawRiceLeaf(c, cx, cy, spanX, spanY, maxHalfW, sf, growth, lesionAlpha, healWaveU, time, magnified) {
    if (growth <= 0.01) return;
    var steps = 44;
    var uMax = clamp(growth, 0.02, 1);

    var upper = [];
    var lower = [];
    var i, u, pt, hw;
    for (i = 0; i <= steps; i++) {
      u = (i / steps) * uMax;
      pt = leafPoint(u, cx, cy, spanX, spanY);
      hw = leafHalfWidth((u / Math.max(uMax, 0.35)) * uMax, maxHalfW) * clamp(growth * 1.15, 0.25, 1);
      upper.push({ x: pt.x + pt.nx * hw, y: pt.y + pt.ny * hw });
      lower.push({ x: pt.x - pt.nx * hw, y: pt.y - pt.ny * hw });
    }

    c.save();
    c.beginPath();
    c.moveTo(upper[0].x, upper[0].y);
    for (i = 1; i < upper.length; i++) c.lineTo(upper[i].x, upper[i].y);
    for (i = lower.length - 1; i >= 0; i--) c.lineTo(lower[i].x, lower[i].y);
    c.closePath();

    if (!magnified) {
      c.shadowColor = 'rgba(6, 61, 41, 0.14)';
      c.shadowBlur = 18 * sf;
      c.shadowOffsetY = 9 * sf;
    }

    var p0 = leafPoint(0, cx, cy, spanX, spanY);
    var p1 = leafPoint(1, cx, cy, spanX, spanY);
    var bladeGrad = c.createLinearGradient(p0.x, p0.y, p1.x, p1.y);
    bladeGrad.addColorStop(0, '#0a5e36');
    bladeGrad.addColorStop(0.45, '#198749');
    bladeGrad.addColorStop(0.82, '#3ba144');
    bladeGrad.addColorStop(1, '#75bf43');
    c.fillStyle = bladeGrad;
    c.fill();
    c.shadowBlur = 0;
    c.shadowOffsetY = 0;

    c.clip();

    // Sunlit upper blade half
    c.beginPath();
    c.moveTo(upper[0].x, upper[0].y);
    for (i = 1; i < upper.length; i++) c.lineTo(upper[i].x, upper[i].y);
    for (i = steps; i >= 0; i--) {
      u = (i / steps) * uMax;
      pt = leafPoint(u, cx, cy, spanX, spanY);
      c.lineTo(pt.x, pt.y);
    }
    c.closePath();
    c.fillStyle = 'rgba(255, 255, 235, 0.12)';
    c.fill();

    // Parallel rice-leaf veins
    var veinOffsets = magnified
      ? [-0.72, -0.54, -0.36, -0.18, 0.18, 0.36, 0.54, 0.72]
      : [-0.60, -0.30, 0.30, 0.60];
    for (var vIdx = 0; vIdx < veinOffsets.length; vIdx++) {
      var frac = veinOffsets[vIdx];
      c.beginPath();
      for (i = 0; i <= steps; i++) {
        u = (i / steps) * uMax;
        pt = leafPoint(u, cx, cy, spanX, spanY);
        hw = leafHalfWidth(u, maxHalfW);
        var vx = pt.x + pt.nx * hw * frac;
        var vy = pt.y + pt.ny * hw * frac;
        if (i === 0) c.moveTo(vx, vy);
        else c.lineTo(vx, vy);
      }
      c.strokeStyle = magnified ? 'rgba(222, 248, 212, 0.36)' : 'rgba(222, 248, 212, 0.22)';
      c.lineWidth = (magnified ? 0.9 : 0.75) * sf;
      c.stroke();
    }

    // Central midrib
    c.beginPath();
    for (i = 0; i <= steps; i++) {
      u = (i / steps) * uMax;
      pt = leafPoint(u, cx, cy, spanX, spanY);
      if (i === 0) c.moveTo(pt.x, pt.y);
      else c.lineTo(pt.x, pt.y);
    }
    c.strokeStyle = 'rgba(238, 252, 224, 0.68)';
    c.lineWidth = (magnified ? 2.1 : 1.7) * sf;
    c.stroke();

    // Subtle cellular grid inside magnified optical lens
    if (magnified) {
      c.strokeStyle = 'rgba(247, 223, 138, 0.15)';
      c.lineWidth = 0.6;
      var stepG = 12 * sf;
      for (var gx = cx - spanX; gx <= cx + spanX; gx += stepG) {
        c.beginPath();
        c.moveTo(gx, cy - spanY);
        c.lineTo(gx, cy + spanY);
        c.stroke();
      }
      for (var gy = cy - spanY; gy <= cy + spanY; gy += stepG) {
        c.beginPath();
        c.moveTo(cx - spanX, gy);
        c.lineTo(cx + spanX, gy);
        c.stroke();
      }
    }

    // Spindle-shaped Leaf Blast lesions
    if (lesionAlpha > 0.01) {
      var corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      for (var lIdx = 0; lIdx < LESIONS.length; lIdx++) {
        var ls = LESIONS[lIdx];
        if (ls.u > uMax - 0.05) continue;
        var healed = clamp((healWaveU - (ls.u - 0.06)) / 0.20, 0, 1);
        var la = lesionAlpha * (1 - easeOutCubic(healed));
        if (la <= 0.01) continue;

        pt = leafPoint(ls.u, cx, cy, spanX, spanY);
        hw = leafHalfWidth(ls.u, maxHalfW);
        var lx = pt.x + pt.nx * hw * ls.off;
        var ly = pt.y + pt.ny * hw * ls.off;
        var rx = ls.rx * sf;
        var ry = ls.ry * sf;

        c.save();
        c.translate(lx, ly);
        c.rotate(pt.ang);
        c.globalAlpha = la;

        c.beginPath();
        c.moveTo(-rx * 1.25, 0);
        c.quadraticCurveTo(0, -ry * 1.45, rx * 1.25, 0);
        c.quadraticCurveTo(0, ry * 1.45, -rx * 1.25, 0);
        c.closePath();
        c.fillStyle = '#eab308';
        c.fill();

        c.beginPath();
        c.moveTo(-rx * 0.92, 0);
        c.quadraticCurveTo(0, -ry * 0.96, rx * 0.92, 0);
        c.quadraticCurveTo(0, ry * 0.96, -rx * 0.92, 0);
        c.closePath();
        c.fillStyle = '#7c2d12';
        c.fill();

        c.beginPath();
        c.moveTo(-rx * 0.52, 0);
        c.quadraticCurveTo(0, -ry * 0.5, rx * 0.52, 0);
        c.quadraticCurveTo(0, ry * 0.5, -rx * 0.52, 0);
        c.closePath();
        c.fillStyle = '#d6b48c';
        c.fill();

        if (magnified && time >= ls.tLock - 0.14) {
          var lockP = easeOutCubic(invLerp(ls.tLock - 0.14, ls.tLock + 0.16, time));
          var bx = rx * 1.45 * lerp(1.35, 1.0, lockP);
          var by = ry * 2.05 * lerp(1.35, 1.0, lockP);
          var tk = 4.2 * sf;
          c.strokeStyle = 'rgba(247, 223, 138, ' + (0.95 * lockP * la).toFixed(3) + ')';
          c.lineWidth = 1.25 * sf;
          c.lineCap = 'round';
          for (var cIdx = 0; cIdx < corners.length; cIdx++) {
            var sx = corners[cIdx][0], sy = corners[cIdx][1];
            c.beginPath();
            c.moveTo(sx * bx, sy * (by - tk));
            c.lineTo(sx * bx, sy * by);
            c.lineTo(sx * (bx - tk), sy * by);
            c.stroke();
          }
        }
        c.restore();
      }
    }

    // Verification vitality sweep along the blade
    if (healWaveU > 0.01 && healWaveU < 1.25) {
      var wp = leafPoint(clamp(healWaveU, 0, 1), cx, cy, spanX, spanY);
      var wg = c.createRadialGradient(wp.x, wp.y, 2, wp.x, wp.y, 48 * sf);
      wg.addColorStop(0, 'rgba(247, 223, 138, 0.55)');
      wg.addColorStop(0.5, 'rgba(132, 204, 22, 0.25)');
      wg.addColorStop(1, 'rgba(132, 204, 22, 0)');
      c.fillStyle = wg;
      c.fillRect(cx - spanX, cy - spanY, spanX * 2, spanY * 2);
    }

    c.restore();
  }

  function render(time) {
    var dim = fitCanvas();
    var w = dim.w, h = dim.h, dpr = dim.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!skipping) {
      var exitP = invLerp(4.46, 4.98, time);
      var splashAlpha = 1 - easeInOutCubic(exitP);
      intro.style.opacity = splashAlpha.toFixed(4);
      intro.style.transform = 'scale(' + (1 + exitP * 0.026).toFixed(4) + ')';
      if (splashAlpha <= 0.002) return;
    }

    var cx = w * 0.5;
    var cy = h * 0.5;
    var isCompact = w < 560;
    var sf = clamp(Math.min(w, h) / (isCompact ? 375 : 680), 0.78, 1.32);
    var baseLogoSize = Math.round((isCompact ? 104 : 118) * sf);

    // Sunlit paddy-mist ivory background
    var bgGrad = ctx.createRadialGradient(cx, cy * 0.9, 10, cx, cy, Math.max(w, h) * 0.78);
    bgGrad.addColorStop(0, '#fcfdf8');
    bgGrad.addColorStop(0.54, '#f2f6ea');
    bgGrad.addColorStop(1, '#e5edd7');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle topographic field contour lines
    var contourAlpha = Math.sin(clamp(invLerp(0.8, 3.8, time), 0, 1) * Math.PI) * 0.14;
    if (contourAlpha > 0.005) {
      ctx.save();
      ctx.strokeStyle = 'rgba(180, 148, 42, ' + contourAlpha.toFixed(3) + ')';
      ctx.lineWidth = 1;
      for (var ci = 0; ci < 4; ci++) {
        ctx.beginPath();
        var oy = h * 0.62 + ci * 18 * sf;
        ctx.moveTo(-20, oy + 20);
        ctx.bezierCurveTo(w * 0.3, oy + 52 * sf, w * 0.62, oy - 36 * sf, w + 20, oy - 10);
        ctx.stroke();
      }
      ctx.restore();
    }

    // PHASE 1 & 2A: Launch Hold -> Condense into Glistening Emerald Dewdrop
    if (time < 1.08) {
      var shrinkP = invLerp(0.55, 0.96, time);
      var antic = time >= 0.50 && time < 0.62
        ? Math.sin(invLerp(0.50, 0.62, time) * Math.PI)
        : 0;
      var logoScale = shrinkP === 0
        ? 1 + antic * 0.035
        : lerp(1.03, 0.08, easeInCubic(shrinkP));
      var logoAlpha = 1 - invLerp(0.84, 0.98, time);

      if (logoAlpha > 0.005) {
        ctx.save();
        ctx.globalAlpha = logoAlpha;
        drawLogo(ctx, cx, cy, baseLogoSize * logoScale);
        ctx.restore();
      }

      var dropIn = invLerp(0.76, 0.95, time);
      var dropOut = invLerp(0.95, 1.08, time);
      if (dropIn > 0 && dropOut < 1) {
        var dr = lerp(2, 12 * sf, spring(dropIn, 12, 5.4)) * (1 - easeInCubic(dropOut));
        if (dr > 0.4) {
          ctx.save();
          var dg = ctx.createRadialGradient(cx - dr * 0.32, cy - dr * 0.35, 1, cx, cy, dr);
          dg.addColorStop(0, '#a7f3d0');
          dg.addColorStop(0.45, '#16a34a');
          dg.addColorStop(1, '#065f38');
          ctx.fillStyle = dg;
          ctx.beginPath();
          ctx.arc(cx, cy, dr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath();
          ctx.ellipse(cx - dr * 0.3, cy - dr * 0.32, dr * 0.24, dr * 0.14, -0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // PHASE 2B & 3: Living Rice Leaf Sprout + True 1.65x Optical Magnifying Lens
    if (time >= 0.92 && time <= 3.24) {
      var spanX = Math.min(w * 0.72, (isCompact ? 235 : 330) * sf);
      var spanY = Math.min(h * 0.44, (isCompact ? 225 : 245) * sf);
      var maxHalfW = (isCompact ? 28 : 33) * sf;

      var leafGrowth = easeOutCubic(invLerp(0.92, 1.44, time));
      var leafFadeOut = 1 - easeInOutCubic(invLerp(2.86, 3.14, time));
      var lesionAlpha = easeOutCubic(invLerp(1.24, 1.56, time));
      var healWaveU = invLerp(2.44, 2.94, time) * 1.25;

      if (leafFadeOut > 0.005) {
        ctx.save();
        ctx.globalAlpha = leafFadeOut;
        drawRiceLeaf(ctx, cx, cy, spanX, spanY, maxHalfW, sf, leafGrowth, lesionAlpha, healWaveU, time, false);
        ctx.restore();
      }

      if (time >= 1.40) {
        var lensPop = invLerp(1.40, 1.66, time);
        var lensMoveP = easeInOutCubic(invLerp(1.56, 2.66, time));
        var recenterP = easeInOutCubic(invLerp(2.66, 2.94, time));
        var contractP = easeInCubic(invLerp(2.94, 3.18, time));

        var uPos = lerp(0.24, 0.74, lensMoveP);
        var spinePt = leafPoint(uPos, cx, cy, spanX, spanY);
        var lx = lerp(spinePt.x, cx, recenterP);
        var ly = lerp(spinePt.y, cy, recenterP);

        var baseLensR = (isCompact ? 46 : 54) * sf;
        var lensScale = spring(lensPop, 12.5, 5.6) * lerp(1.0, 0.34, contractP);
        var lensR = Math.max(0.5, baseLensR * lensScale);
        var lensAlpha = clamp(invLerp(1.40, 1.50, time), 0, 1) * (1 - invLerp(3.06, 3.20, time));

        if (lensAlpha > 0.005 && lensR > 1.5) {
          ctx.save();
          ctx.globalAlpha = lensAlpha;

          ctx.save();
          ctx.shadowColor = 'rgba(6, 61, 41, 0.22)';
          ctx.shadowBlur = 22 * sf;
          ctx.shadowOffsetY = 10 * sf;
          ctx.fillStyle = '#f5f8f0';
          ctx.beginPath();
          ctx.arc(lx, ly, lensR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Clipped optical aperture with 1.65x zoom
          ctx.save();
          ctx.beginPath();
          ctx.arc(lx, ly, lensR - 2, 0, Math.PI * 2);
          ctx.clip();

          var glassBg = ctx.createRadialGradient(lx - lensR * 0.25, ly - lensR * 0.25, 4, lx, ly, lensR);
          glassBg.addColorStop(0, '#ffffff');
          glassBg.addColorStop(1, '#eef5e4');
          ctx.fillStyle = glassBg;
          ctx.fillRect(lx - lensR, ly - lensR, lensR * 2, lensR * 2);

          if (leafFadeOut > 0.01) {
            ctx.save();
            ctx.globalAlpha = leafFadeOut * lensAlpha;
            ctx.translate(lx, ly);
            ctx.scale(1.65, 1.65);
            ctx.translate(-lx, -ly);
            drawRiceLeaf(ctx, cx, cy, spanX, spanY, maxHalfW, sf, leafGrowth, lesionAlpha, healWaveU, time, true);
            ctx.restore();
          }

          if (time >= 1.58 && time <= 2.78) {
            var sweepCycle = ((time - 1.58) * 1.15) % 1;
            var sy = ly - lensR + sweepCycle * (lensR * 2);
            var beamG = ctx.createLinearGradient(lx, sy - 14 * sf, lx, sy + 14 * sf);
            beamG.addColorStop(0, 'rgba(231, 189, 80, 0)');
            beamG.addColorStop(0.5, 'rgba(247, 223, 138, 0.55)');
            beamG.addColorStop(1, 'rgba(231, 189, 80, 0)');
            ctx.fillStyle = beamG;
            ctx.fillRect(lx - lensR, sy - 14 * sf, lensR * 2, 28 * sf);

            ctx.strokeStyle = 'rgba(247, 223, 138, 0.95)';
            ctx.lineWidth = 1.6 * sf;
            ctx.beginPath();
            ctx.moveTo(lx - lensR, sy);
            ctx.lineTo(lx + lensR, sy);
            ctx.stroke();
          }

          // Specular glass crescent
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.lineWidth = 3.2 * sf;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(lx, ly, lensR - 7.5 * sf, Math.PI * 1.08, Math.PI * 1.42);
          ctx.stroke();

          ctx.restore();

          // Sleek forest-green magnifying handle at 45 deg, retracts cleanly on recenter
          var handleLen = (isCompact ? 24 : 29) * sf * (1 - easeInOutCubic(recenterP)) * lensScale;
          if (handleLen > 1.5) {
            var angH = Math.PI * 0.25;
            ctx.save();
            ctx.strokeStyle = '#06472c';
            ctx.lineWidth = 7.4 * sf * lensScale;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(lx + Math.cos(angH) * (lensR + 1.5), ly + Math.sin(angH) * (lensR + 1.5));
            ctx.lineTo(lx + Math.cos(angH) * (lensR + handleLen), ly + Math.sin(angH) * (lensR + handleLen));
            ctx.stroke();
            ctx.restore();
          }

          // Optical lens bezel
          ctx.strokeStyle = '#06472c';
          ctx.lineWidth = lerp(5.0, 3.0, contractP) * sf;
          ctx.beginPath();
          ctx.arc(lx, ly, lensR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(132, 204, 22, 0.45)';
          ctx.lineWidth = 1.1 * sf;
          ctx.beginPath();
          ctx.arc(lx, ly, lensR - 3 * sf, 0, Math.PI * 2);
          ctx.stroke();

          // 3 viewfinder brackets (top-left, top-right, bottom-left) leaving bottom-right clean for handle
          var brFade = (1 - recenterP) * clamp(invLerp(1.50, 1.72, time), 0, 1);
          if (brFade > 0.01) {
            var box = lensR + 9 * sf;
            var seg = 10.5 * sf;
            var rCor = 4.5 * sf;
            var brCorners = [[-1, -1], [1, -1], [-1, 1]];
            ctx.save();
            ctx.globalAlpha = brFade * lensAlpha;
            ctx.strokeStyle = '#087443';
            ctx.lineWidth = 2.4 * sf;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (var bIdx = 0; bIdx < brCorners.length; bIdx++) {
              var bsx = brCorners[bIdx][0], bsy = brCorners[bIdx][1];
              ctx.beginPath();
              ctx.moveTo(lx + bsx * box, ly + bsy * (box - seg));
              ctx.lineTo(lx + bsx * box, ly + bsy * (box - rCor));
              ctx.quadraticCurveTo(lx + bsx * box, ly + bsy * box, lx + bsx * (box - rCor), ly + bsy * box);
              ctx.lineTo(lx + bsx * (box - seg), ly + bsy * box);
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.restore();
        }
      }

      // Clean floating diagnostic status pill
      if (time >= 1.56 && time <= 2.98) {
        var pillIn = easeOutCubic(invLerp(1.56, 1.76, time));
        var pillOut = 1 - easeInOutCubic(invLerp(2.78, 2.98, time));
        var pa = pillIn * pillOut;
        if (pa > 0.01) {
          var label = 'Scanning Rice Leaf\u2026';
          var dotCol = '#087443';
          if (time >= 1.76 && time < 2.18) {
            label = 'Leaf Blast \u00b7 Spotting';
            dotCol = '#d97706';
          } else if (time >= 2.18 && time < 2.54) {
            label = 'Severity Check \u00b7 Mild';
            dotCol = '#ca8a04';
          } else if (time >= 2.54) {
            label = 'Diagnosis Ready \u00b7 98%';
            dotCol = '#16a34a';
          }

          var pillY = h - Math.max(54, Math.min(92, h * 0.12));
          ctx.save();
          ctx.globalAlpha = pa;
          ctx.font = '700 ' + Math.round(11.5 * sf) + 'px "Outfit", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          var tw = ctx.measureText(label).width;
          var pw = tw + 30 * sf;
          var ph = 27 * sf;

          ctx.shadowColor = 'rgba(6, 61, 41, 0.09)';
          ctx.shadowBlur = 12 * sf;
          ctx.shadowOffsetY = 4 * sf;
          roundRectPath(ctx, cx - pw / 2, pillY - ph / 2, pw, ph, ph / 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.shadowOffsetY = 0;
          ctx.strokeStyle = 'rgba(8, 116, 67, 0.14)';
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = dotCol;
          ctx.beginPath();
          ctx.arc(cx - pw / 2 + 12 * sf, pillY, 3.4 * sf, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#163022';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, cx - pw / 2 + 21 * sf, pillY + 0.5);
          ctx.restore();
        }
      }
    }

    // PHASE 4 & 5: Golden Harvest Panicle Burst + Liquid-Glass Ripple + Brand Lock-Up
    if (time >= 3.08) {
      var maxR = Math.min(Math.min(w, h) * 0.44, (isCompact ? 168 : 225) * sf);
      var centerY = cy - 12 * sf;

      // 8 golden rice grains arcing outward
      var grainP = invLerp(3.10, 3.92, time);
      if (grainP > 0 && grainP < 1) {
        var ge = easeOutQuart(grainP);
        var ga = Math.sin(Math.min(grainP * 3.2, 1) * Math.PI * 0.5) * Math.pow(1 - grainP, 1.25);
        ctx.save();
        ctx.globalAlpha = ga * 0.94;
        for (var gi = 0; gi < 8; gi++) {
          var baseAng = -Math.PI * 0.75 + (gi / 8) * Math.PI * 2 + ge * 0.35;
          var dist = lerp(26 * sf, ((isCompact ? 104 : 142) + (gi % 2) * 16) * sf, ge);
          var gxPos = cx + Math.cos(baseAng) * dist;
          var gyPos = centerY + Math.sin(baseAng) * dist;
          ctx.save();
          ctx.translate(gxPos, gyPos);
          ctx.rotate(baseAng + Math.PI * 0.5);
          var gr = lerp(1.05, 0.62, ge) * sf;
          var gGrad = ctx.createLinearGradient(-5, -5, 5, 5);
          gGrad.addColorStop(0, '#f7df8a');
          gGrad.addColorStop(0.55, '#eab308');
          gGrad.addColorStop(1, '#c98212');
          ctx.fillStyle = gGrad;
          ctx.beginPath();
          ctx.ellipse(0, 0, 4.0 * gr, 8.6 * gr, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // Staggered concentric refractive shockwave rings
      var rings = [
        { delay: 0.00, dur: 0.80, color: 'rgba(13, 148, 92, A)',   width: [3.0, 0.7],  alpha: 0.78, scale: 0.94 },
        { delay: 0.03, dur: 0.86, color: 'rgba(255, 255, 255, A)', width: [14.0, 2.6], alpha: 0.74, scale: 1.00 },
        { delay: 0.06, dur: 0.88, color: 'rgba(6, 61, 41, A)',     width: [1.8, 0.5],  alpha: 0.28, scale: 1.04 },
        { delay: 0.11, dur: 0.92, color: 'rgba(20, 154, 94, A)',   width: [1.6, 0.45], alpha: 0.32, scale: 1.09 },
        { delay: 0.16, dur: 0.96, color: 'rgba(231, 189, 80, A)',  width: [2.2, 0.4],  alpha: 0.40, scale: 1.15 }
      ];
      ctx.save();
      for (var rIdx = 0; rIdx < rings.length; rIdx++) {
        var rg = rings[rIdx];
        var rp = invLerp(3.10 + rg.delay, 3.10 + rg.delay + rg.dur, time);
        if (rp <= 0 || rp >= 1) continue;
        var eased = easeOutQuart(rp);
        var rad = lerp(10 * sf, maxR * rg.scale, eased);
        var fade = Math.sin(Math.min(rp * 3.5, 1) * Math.PI * 0.5) * Math.pow(1 - rp, 1.5);
        ctx.strokeStyle = rg.color.replace('A', (rg.alpha * fade).toFixed(3));
        ctx.lineWidth = lerp(rg.width[0], rg.width[1], eased) * sf;
        ctx.beginPath();
        ctx.arc(cx, centerY, rad, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Soft elevated white squircle tile behind emblem
      var tileP = invLerp(3.44, 3.92, time);
      if (tileP > 0.005) {
        var te = easeOutCubic(tileP);
        var tileSize = (isCompact ? 114 : 132) * sf * lerp(0.88, 1.0, te);
        ctx.save();
        ctx.globalAlpha = te;
        ctx.shadowColor = 'rgba(6, 61, 41, 0.12)';
        ctx.shadowBlur = 28 * sf;
        ctx.shadowOffsetY = 12 * sf;
        roundRectPath(ctx, cx - tileSize / 2, centerY - tileSize / 2, tileSize, tileSize, tileSize * 0.26);
        var tileGrad = ctx.createLinearGradient(cx, centerY - tileSize / 2, cx, centerY + tileSize / 2);
        tileGrad.addColorStop(0, '#ffffff');
        tileGrad.addColorStop(1, '#f4f8ef');
        ctx.fillStyle = tileGrad;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = 'rgba(8, 116, 67, 0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      // Emblem springs up inside the blooming wave
      var popBackP = invLerp(3.16, 3.76, time);
      if (popBackP > 0.005) {
        var s = spring(popBackP, 12.2, 5.4);
        var drawSz = (isCompact ? 86 : 98) * sf * s;
        ctx.save();
        ctx.globalAlpha = clamp(invLerp(3.16, 3.30, time), 0, 1);
        drawLogo(ctx, cx, centerY, drawSz);
        ctx.restore();
      }

      // Wordmark "Oryzatix" + subtitle
      var wordP = invLerp(3.76, 4.20, time);
      if (wordP > 0.005) {
        var we = easeOutCubic(wordP);
        var wordY = cy + (isCompact ? 74 : 84) * sf + lerp(8 * sf, 0, we);

        ctx.save();
        ctx.globalAlpha = we;
        ctx.font = '700 ' + Math.round((isCompact ? 24 : 28) * sf) + 'px "Outfit", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
        ctx.textBaseline = 'middle';
        var prefix = 'Oryzati';
        var suffix = 'x';
        var wPre = ctx.measureText(prefix).width;
        var wSuf = ctx.measureText(suffix).width;
        var startX = cx - (wPre + wSuf) / 2;

        ctx.textAlign = 'left';
        ctx.fillStyle = '#063d29';
        ctx.fillText(prefix, startX, wordY);
        ctx.fillStyle = '#087443';
        ctx.fillText(suffix, startX + wPre, wordY);

        var subP = easeOutCubic(invLerp(3.92, 4.30, time));
        if (subP > 0.01) {
          ctx.globalAlpha = subP * 0.72;
          ctx.font = '600 ' + Math.round((isCompact ? 10 : 11) * sf) + 'px "Outfit", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
          ctx.fillStyle = '#4f6157';
          ctx.textAlign = 'center';
          ctx.fillText('RICE LEAF AI \u00b7 FIELD DIAGNOSTICS', cx, wordY + 22 * sf);
        }
        ctx.restore();
      }
    }
  }

  function cleanup() {
    if (done) return;
    done = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (intro && intro.parentNode) intro.remove();
  }

  function skipNow() {
    if (done || skipping) return;
    skipping = true;
    if (rafId) cancelAnimationFrame(rafId);
    intro.classList.add('is-skipping');
    setTimeout(cleanup, 400);
  }

  function onKey(e) {
    if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') skipNow();
  }

  function onResize() {
    if (!done && !skipping) {
      var elapsed = startNow ? (performance.now() - startNow) / 1000 : 0;
      render(clamp(elapsed, 0, DURATION));
    }
  }

  function frame(now) {
    if (done || skipping) return;
    if (!startNow) startNow = now;
    var elapsed = (now - startNow) / 1000;
    if (elapsed >= DURATION) {
      cleanup();
      return;
    }
    render(elapsed);
    rafId = requestAnimationFrame(frame);
  }

  intro.addEventListener('click', skipNow);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);

  function startPlayback() {
    if (done || skipping || rafId) return;
    render(0);
    intro.classList.add('is-canvas-ready');
    rafId = requestAnimationFrame(frame);
  }

  if (!logoImg || (logoImg.complete && logoImg.naturalWidth > 0)) {
    startPlayback();
  } else {
    logoImg.addEventListener('load', startPlayback, { once: true });
    logoImg.addEventListener('error', startPlayback, { once: true });
    setTimeout(startPlayback, 250);
  }

  // Hard fallback guard in case tab stays backgrounded
  setTimeout(cleanup, 6400);
})();
