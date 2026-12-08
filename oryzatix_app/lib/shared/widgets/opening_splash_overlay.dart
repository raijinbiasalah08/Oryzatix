import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Full-screen Living Leaf & Optical Lens opening animation for Oryzatix.
/// Mounts over the live app shell so the final beat cross-fades directly
/// into the login or dashboard screen with zero flash.
class OpeningSplashOverlay extends StatefulWidget {
  const OpeningSplashOverlay({
    super.key,
    required this.holdUntilReady,
    required this.onFinished,
  });

  /// While true (e.g., auth check still in flight), pauses cleanly on the
  /// brand lock-up frame before running the final cross-fade out.
  final bool holdUntilReady;

  /// Called once the opening animation has completely faded out.
  final VoidCallback onFinished;

  @override
  State<OpeningSplashOverlay> createState() => _OpeningSplashOverlayState();
}

class _OpeningSplashOverlayState extends State<OpeningSplashOverlay>
    with TickerProviderStateMixin {
  static const double _totalSeconds = 5.0;
  static const double _lockupPauseProgress = 4.38 / _totalSeconds;

  late final AnimationController _controller;
  late final AnimationController _skipController;
  ui.Image? _logoImage;
  bool _started = false;
  bool _skipping = false;
  bool _finished = false;
  bool _holdingForReady = false;
  Timer? _fallbackTimer;

  @override
  void initState() {
    super.initState();

    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 5000),
    )
      ..addListener(_onTick)
      ..addStatusListener(_onStatusChanged);

    _skipController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 360),
    )..addStatusListener((status) {
        if (status == AnimationStatus.completed) {
          _completeOnce();
        }
      });

    _loadLogo();

    // Ensure playback begins promptly even if asset decoding takes longer.
    _fallbackTimer = Timer(const Duration(milliseconds: 250), _startPlayback);
  }

  Future<void> _loadLogo() async {
    try {
      final data = await rootBundle.load('assets/images/logo.png');
      final codec = await ui.instantiateImageCodec(
        data.buffer.asUint8List(),
        targetWidth: 256,
        targetHeight: 256,
      );
      final frame = await codec.getNextFrame();
      if (!mounted) {
        frame.image.dispose();
        return;
      }
      setState(() {
        _logoImage = frame.image;
      });
      _startPlayback();
    } catch (_) {
      _startPlayback();
    }
  }

  void _startPlayback() {
    if (!mounted || _started || _finished) return;
    _started = true;
    _fallbackTimer?.cancel();

    final reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduceMotion) {
      if (!widget.holdUntilReady) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _completeOnce());
      } else {
        _holdingForReady = true;
        _controller.value = _lockupPauseProgress;
      }
      return;
    }

    _controller.forward();
  }

  void _onTick() {
    if (_skipping || _finished) return;
    if (widget.holdUntilReady &&
        !_holdingForReady &&
        _controller.value >= _lockupPauseProgress) {
      _holdingForReady = true;
      _controller.stop();
    }
  }

  void _onStatusChanged(AnimationStatus status) {
    if (status == AnimationStatus.completed) {
      _completeOnce();
    }
  }

  @override
  void didUpdateWidget(covariant OpeningSplashOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.holdUntilReady && !widget.holdUntilReady && _holdingForReady) {
      _holdingForReady = false;
      final reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
      if (reduceMotion) {
        _completeOnce();
      } else if (!_skipping && !_finished) {
        _controller.forward();
      }
    }
  }

  void _handleSkip() {
    if (_finished || _skipping || widget.holdUntilReady) return;
    _skipping = true;
    _controller.stop();
    _skipController.forward();
  }

  void _completeOnce() {
    if (_finished) return;
    _finished = true;
    if (mounted) {
      widget.onFinished();
    }
  }

  @override
  void dispose() {
    _fallbackTimer?.cancel();
    _controller.dispose();
    _skipController.dispose();
    _logoImage?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _handleSkip,
      child: AnimatedBuilder(
        animation: Listenable.merge([_controller, _skipController]),
        builder: (context, _) {
          final time = _controller.value * _totalSeconds;
          final exitP = _invLerp(4.46, 4.98, time);
          final skipP = Curves.easeInOut.transform(_skipController.value);
          final naturalOpacity = 1.0 - _easeInOutCubic(exitP);
          final opacity = (_skipping ? (1.0 - skipP) : naturalOpacity).clamp(0.0, 1.0);
          final scale = _skipping ? (1.0 + skipP * 0.025) : (1.0 + exitP * 0.026);

          return IgnorePointer(
            ignoring: _skipping || exitP > 0.35,
            child: Opacity(
              opacity: opacity,
              child: Transform.scale(
                scale: scale,
                child: SizedBox.expand(
                  child: CustomPaint(
                    painter: _LivingLeafPainter(
                      time: time,
                      logoImage: _logoImage,
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _LesionSpec {
  const _LesionSpec({
    required this.u,
    required this.off,
    required this.rx,
    required this.ry,
    required this.tLock,
  });

  final double u;
  final double off;
  final double rx;
  final double ry;
  final double tLock;
}

class _SpinePoint {
  const _SpinePoint(this.x, this.y, this.nx, this.ny, this.ang);

  final double x;
  final double y;
  final double nx;
  final double ny;
  final double ang;
}

class _RingSpec {
  const _RingSpec({
    required this.delay,
    required this.dur,
    required this.color,
    required this.wStart,
    required this.wEnd,
    required this.alpha,
    required this.scale,
  });

  final double delay;
  final double dur;
  final Color color;
  final double wStart;
  final double wEnd;
  final double alpha;
  final double scale;
}

double _clamp(double v, [double a = 0.0, double b = 1.0]) =>
    v < a ? a : (v > b ? b : v);

double _lerp(double a, double b, double p) => a + (b - a) * p;

double _invLerp(double a, double b, double v) => _clamp((v - a) / (b - a));

double _easeOutCubic(double x) => 1.0 - math.pow(1.0 - x, 3).toDouble();

double _easeInCubic(double x) => x * x * x;

double _easeInOutCubic(double x) => x < 0.5
    ? 4.0 * x * x * x
    : 1.0 - math.pow(-2.0 * x + 2.0, 3).toDouble() / 2.0;

double _easeOutQuart(double x) => 1.0 - math.pow(1.0 - x, 4).toDouble();

double _spring(double x, {double stiffness = 13.0, double damping = 5.2}) {
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  final raw = 1.0 - math.exp(-damping * x) * math.cos(stiffness * x);
  final end = 1.0 - math.exp(-damping) * math.cos(stiffness);
  return raw / end;
}

class _LivingLeafPainter extends CustomPainter {
  _LivingLeafPainter({
    required this.time,
    required this.logoImage,
  });

  final double time;
  final ui.Image? logoImage;

  static const List<_LesionSpec> _lesions = [
    _LesionSpec(u: 0.34, off: -0.22, rx: 11.5, ry: 3.8, tLock: 1.78),
    _LesionSpec(u: 0.52, off: 0.18, rx: 13.0, ry: 4.3, tLock: 2.12),
    _LesionSpec(u: 0.67, off: -0.14, rx: 10.0, ry: 3.4, tLock: 2.42),
  ];

  static const List<_RingSpec> _rings = [
    _RingSpec(
      delay: 0.00,
      dur: 0.80,
      color: Color(0xFF0D945C),
      wStart: 3.0,
      wEnd: 0.7,
      alpha: 0.78,
      scale: 0.94,
    ),
    _RingSpec(
      delay: 0.03,
      dur: 0.86,
      color: Color(0xFFFFFFFF),
      wStart: 14.0,
      wEnd: 2.6,
      alpha: 0.74,
      scale: 1.00,
    ),
    _RingSpec(
      delay: 0.06,
      dur: 0.88,
      color: Color(0xFF063D29),
      wStart: 1.8,
      wEnd: 0.5,
      alpha: 0.28,
      scale: 1.04,
    ),
    _RingSpec(
      delay: 0.11,
      dur: 0.92,
      color: Color(0xFF149A5E),
      wStart: 1.6,
      wEnd: 0.45,
      alpha: 0.32,
      scale: 1.09,
    ),
    _RingSpec(
      delay: 0.16,
      dur: 0.96,
      color: Color(0xFFE7BD50),
      wStart: 2.2,
      wEnd: 0.4,
      alpha: 0.40,
      scale: 1.15,
    ),
  ];

  _SpinePoint _leafPoint(
    double u,
    double cx,
    double cy,
    double spanX,
    double spanY,
  ) {
    final x0 = cx - spanX * 0.56;
    final y0 = cy + spanY * 0.52;
    final x1 = cx - spanX * 0.05;
    final y1 = cy - spanY * 0.06;
    final x2 = cx + spanX * 0.54;
    final y2 = cy - spanY * 0.48;
    final omt = 1.0 - u;
    final x = omt * omt * x0 + 2.0 * omt * u * x1 + u * u * x2;
    final y = omt * omt * y0 + 2.0 * omt * u * y1 + u * u * y2;
    final tx = 2.0 * omt * (x1 - x0) + 2.0 * u * (x2 - x1);
    final ty = 2.0 * omt * (y1 - y0) + 2.0 * u * (y2 - y1);
    final len = math.sqrt(tx * tx + ty * ty);
    final safeLen = len > 0.0001 ? len : 1.0;
    return _SpinePoint(x, y, -ty / safeLen, tx / safeLen, math.atan2(ty, tx));
  }

  double _leafHalfWidth(double u, double maxHalfW) {
    return math.sin(math.pow(_clamp(u), 0.78) * math.pi) * maxHalfW;
  }

  void _drawLogo(Canvas canvas, double cx, double cy, double size, double alpha) {
    if (alpha <= 0.005 || size <= 1.0) return;
    if (logoImage != null) {
      final src = Rect.fromLTWH(
        0,
        0,
        logoImage!.width.toDouble(),
        logoImage!.height.toDouble(),
      );
      final dst = Rect.fromCenter(center: Offset(cx, cy), width: size, height: size);
      final paint = Paint()
        ..filterQuality = FilterQuality.high
        ..color = Color.fromRGBO(255, 255, 255, alpha);
      canvas.drawImageRect(logoImage!, src, dst, paint);
      return;
    }

    // Minimal botanical arc fallback before image decode finishes
    final r = size * 0.40;
    final arcPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = size * 0.065
      ..color = const Color(0xFF087443).withValues(alpha: alpha);
    canvas.drawArc(
      Rect.fromCircle(center: Offset(cx, cy), radius: r),
      0.3,
      math.pi * 1.65,
      false,
      arcPaint,
    );
  }

  void _drawRiceLeaf(
    Canvas canvas, {
    required double cx,
    required double cy,
    required double spanX,
    required double spanY,
    required double maxHalfW,
    required double sf,
    required double growth,
    required double lesionAlpha,
    required double healWaveU,
    required double globalAlpha,
    required bool magnified,
  }) {
    if (growth <= 0.01 || globalAlpha <= 0.005) return;
    const steps = 44;
    final uMax = _clamp(growth, 0.02, 1.0);

    final upper = <Offset>[];
    final lower = <Offset>[];
    for (var i = 0; i <= steps; i++) {
      final u = (i / steps) * uMax;
      final pt = _leafPoint(u, cx, cy, spanX, spanY);
      final hw = _leafHalfWidth((u / math.max(uMax, 0.35)) * uMax, maxHalfW) *
          _clamp(growth * 1.15, 0.25, 1.0);
      upper.add(Offset(pt.x + pt.nx * hw, pt.y + pt.ny * hw));
      lower.add(Offset(pt.x - pt.nx * hw, pt.y - pt.ny * hw));
    }

    final bladePath = Path()..moveTo(upper.first.dx, upper.first.dy);
    for (var i = 1; i < upper.length; i++) {
      bladePath.lineTo(upper[i].dx, upper[i].dy);
    }
    for (var i = lower.length - 1; i >= 0; i--) {
      bladePath.lineTo(lower[i].dx, lower[i].dy);
    }
    bladePath.close();

    canvas.save();

    if (!magnified) {
      final shadowPaint = Paint()
        ..color = const Color(0xFF063D29).withValues(alpha: 0.14 * globalAlpha)
        ..maskFilter = MaskFilter.blur(BlurStyle.normal, 10 * sf);
      canvas.save();
      canvas.translate(0, 8 * sf);
      canvas.drawPath(bladePath, shadowPaint);
      canvas.restore();
    }

    final p0 = _leafPoint(0, cx, cy, spanX, spanY);
    final p1 = _leafPoint(1, cx, cy, spanX, spanY);
    final bladePaint = Paint()
      ..shader = ui.Gradient.linear(
        Offset(p0.x, p0.y),
        Offset(p1.x, p1.y),
        [
          const Color(0xFF0A5E36).withValues(alpha: globalAlpha),
          const Color(0xFF198749).withValues(alpha: globalAlpha),
          const Color(0xFF3BA144).withValues(alpha: globalAlpha),
          const Color(0xFF75BF43).withValues(alpha: globalAlpha),
        ],
        const [0.0, 0.45, 0.82, 1.0],
      );
    canvas.drawPath(bladePath, bladePaint);

    canvas.clipPath(bladePath);

    // Sunlit upper half sheen
    final topHalf = Path()..moveTo(upper.first.dx, upper.first.dy);
    for (var i = 1; i < upper.length; i++) {
      topHalf.lineTo(upper[i].dx, upper[i].dy);
    }
    for (var i = steps; i >= 0; i--) {
      final u = (i / steps) * uMax;
      final pt = _leafPoint(u, cx, cy, spanX, spanY);
      topHalf.lineTo(pt.x, pt.y);
    }
    topHalf.close();
    canvas.drawPath(
      topHalf,
      Paint()..color = const Color(0xFFFFFFEB).withValues(alpha: 0.12 * globalAlpha),
    );

    // Parallel rice-leaf veins
    final veinOffsets = magnified
        ? const [-0.72, -0.54, -0.36, -0.18, 0.18, 0.36, 0.54, 0.72]
        : const [-0.60, -0.30, 0.30, 0.60];
    final veinPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = (magnified ? 0.9 : 0.75) * sf
      ..color = const Color(0xFFDEF8D4).withValues(
        alpha: (magnified ? 0.36 : 0.22) * globalAlpha,
      );
    for (final frac in veinOffsets) {
      final vp = Path();
      for (var i = 0; i <= steps; i++) {
        final u = (i / steps) * uMax;
        final pt = _leafPoint(u, cx, cy, spanX, spanY);
        final hw = _leafHalfWidth(u, maxHalfW);
        final vx = pt.x + pt.nx * hw * frac;
        final vy = pt.y + pt.ny * hw * frac;
        if (i == 0) {
          vp.moveTo(vx, vy);
        } else {
          vp.lineTo(vx, vy);
        }
      }
      canvas.drawPath(vp, veinPaint);
    }

    // Central midrib
    final midrib = Path();
    for (var i = 0; i <= steps; i++) {
      final u = (i / steps) * uMax;
      final pt = _leafPoint(u, cx, cy, spanX, spanY);
      if (i == 0) {
        midrib.moveTo(pt.x, pt.y);
      } else {
        midrib.lineTo(pt.x, pt.y);
      }
    }
    canvas.drawPath(
      midrib,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = (magnified ? 2.1 : 1.7) * sf
        ..color = const Color(0xFFEEFCE0).withValues(alpha: 0.68 * globalAlpha),
    );

    // Subtle cellular grid inside magnified optical lens
    if (magnified) {
      final gridPaint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 0.6
        ..color = const Color(0xFFF7DF8A).withValues(alpha: 0.15 * globalAlpha);
      final stepG = 12.0 * sf;
      for (var gx = cx - spanX; gx <= cx + spanX; gx += stepG) {
        canvas.drawLine(Offset(gx, cy - spanY), Offset(gx, cy + spanY), gridPaint);
      }
      for (var gy = cy - spanY; gy <= cy + spanY; gy += stepG) {
        canvas.drawLine(Offset(cx - spanX, gy), Offset(cx + spanX, gy), gridPaint);
      }
    }

    // Spindle-shaped Leaf Blast lesions
    if (lesionAlpha > 0.01) {
      const bracketCorners = [
        [-1.0, -1.0],
        [1.0, -1.0],
        [-1.0, 1.0],
        [1.0, 1.0],
      ];
      for (final ls in _lesions) {
        if (ls.u > uMax - 0.05) continue;
        final healed = _clamp((healWaveU - (ls.u - 0.06)) / 0.20);
        final la = lesionAlpha * (1.0 - _easeOutCubic(healed)) * globalAlpha;
        if (la <= 0.01) continue;

        final pt = _leafPoint(ls.u, cx, cy, spanX, spanY);
        final hw = _leafHalfWidth(ls.u, maxHalfW);
        final lx = pt.x + pt.nx * hw * ls.off;
        final ly = pt.y + pt.ny * hw * ls.off;
        final rx = ls.rx * sf;
        final ry = ls.ry * sf;

        canvas.save();
        canvas.translate(lx, ly);
        canvas.rotate(pt.ang);

        void drawSpindle(double sx, double sy, Color color) {
          final p = Path()
            ..moveTo(-sx, 0)
            ..quadraticBezierTo(0, -sy, sx, 0)
            ..quadraticBezierTo(0, sy, -sx, 0)
            ..close();
          canvas.drawPath(p, Paint()..color = color.withValues(alpha: la));
        }

        drawSpindle(rx * 1.25, ry * 1.45, const Color(0xFFEAB308));
        drawSpindle(rx * 0.92, ry * 0.96, const Color(0xFF7C2D12));
        drawSpindle(rx * 0.52, ry * 0.50, const Color(0xFFD6B48C));

        if (magnified && time >= ls.tLock - 0.14) {
          final lockP = _easeOutCubic(_invLerp(ls.tLock - 0.14, ls.tLock + 0.16, time));
          final bx = rx * 1.45 * _lerp(1.35, 1.0, lockP);
          final by = ry * 2.05 * _lerp(1.35, 1.0, lockP);
          final tk = 4.2 * sf;
          final bp = Paint()
            ..style = PaintingStyle.stroke
            ..strokeCap = StrokeCap.round
            ..strokeWidth = 1.25 * sf
            ..color = const Color(0xFFF7DF8A).withValues(alpha: 0.95 * lockP * la);
          for (final c in bracketCorners) {
            final sx = c[0];
            final sy = c[1];
            final cornerPath = Path()
              ..moveTo(sx * bx, sy * (by - tk))
              ..lineTo(sx * bx, sy * by)
              ..lineTo(sx * (bx - tk), sy * by);
            canvas.drawPath(cornerPath, bp);
          }
        }
        canvas.restore();
      }
    }

    // Verification vitality sheen sweeping along the leaf
    if (healWaveU > 0.01 && healWaveU < 1.25) {
      final wp = _leafPoint(_clamp(healWaveU), cx, cy, spanX, spanY);
      final rad = 48.0 * sf;
      final wavePaint = Paint()
        ..shader = ui.Gradient.radial(
          Offset(wp.x, wp.y),
          rad,
          [
            const Color(0xFFF7DF8A).withValues(alpha: 0.55 * globalAlpha),
            const Color(0xFF84CC16).withValues(alpha: 0.25 * globalAlpha),
            const Color(0xFF84CC16).withValues(alpha: 0.0),
          ],
          const [0.0, 0.5, 1.0],
        );
      canvas.drawCircle(Offset(wp.x, wp.y), rad, wavePaint);
    }

    canvas.restore();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final cx = w * 0.5;
    final cy = h * 0.5;
    final isCompact = w < 560;
    final sf = _clamp(math.min(w, h) / (isCompact ? 375.0 : 680.0), 0.78, 1.32);
    final baseLogoSize = (isCompact ? 104.0 : 118.0) * sf;

    // 1. Warm sunlit paddy-mist ivory background
    final bgPaint = Paint()
      ..shader = ui.Gradient.radial(
        Offset(cx, cy * 0.9),
        math.max(w, h) * 0.78,
        const [Color(0xFFFCFDF8), Color(0xFFF2F6EA), Color(0xFFE5EDD7)],
        const [0.0, 0.54, 1.0],
      );
    canvas.drawRect(Offset.zero & size, bgPaint);

    // Subtle topographic paddy contour lines
    final contourAlpha = math.sin(_invLerp(0.8, 3.8, time) * math.pi) * 0.14;
    if (contourAlpha > 0.005) {
      final cPaint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.0
        ..color = const Color(0xFFB4942A).withValues(alpha: contourAlpha);
      for (var ci = 0; ci < 4; ci++) {
        final oy = h * 0.62 + ci * 18.0 * sf;
        final path = Path()
          ..moveTo(-20, oy + 20)
          ..cubicTo(
            w * 0.3,
            oy + 52 * sf,
            w * 0.62,
            oy - 36 * sf,
            w + 20,
            oy - 10,
          );
        canvas.drawPath(path, cPaint);
      }
    }

    // PHASE 1 & 2A: Launch Hold -> Condense into Glistening Emerald Dewdrop
    if (time < 1.08) {
      final shrinkP = _invLerp(0.55, 0.96, time);
      final antic = time >= 0.50 && time < 0.62
          ? math.sin(_invLerp(0.50, 0.62, time) * math.pi)
          : 0.0;
      final logoScale = shrinkP == 0.0
          ? 1.0 + antic * 0.035
          : _lerp(1.03, 0.08, _easeInCubic(shrinkP));
      final logoAlpha = 1.0 - _invLerp(0.84, 0.98, time);

      _drawLogo(canvas, cx, cy, baseLogoSize * logoScale, logoAlpha);

      final dropIn = _invLerp(0.76, 0.95, time);
      final dropOut = _invLerp(0.95, 1.08, time);
      if (dropIn > 0.0 && dropOut < 1.0) {
        final dr = _lerp(2.0, 12.0 * sf, _spring(dropIn, stiffness: 12.0, damping: 5.4)) *
            (1.0 - _easeInCubic(dropOut));
        if (dr > 0.4) {
          final dropPaint = Paint()
            ..shader = ui.Gradient.radial(
              Offset(cx - dr * 0.32, cy - dr * 0.35),
              dr,
              const [Color(0xFFA7F3D0), Color(0xFF16A34A), Color(0xFF065F38)],
              const [0.0, 0.45, 1.0],
            );
          canvas.drawCircle(Offset(cx, cy), dr, dropPaint);

          canvas.save();
          canvas.translate(cx - dr * 0.30, cy - dr * 0.32);
          canvas.rotate(-0.6);
          canvas.drawOval(
            Rect.fromCenter(center: Offset.zero, width: dr * 0.48, height: dr * 0.28),
            Paint()..color = const Color(0xD9FFFFFF),
          );
          canvas.restore();
        }
      }
    }

    // PHASE 2B & 3: Living Rice Leaf Sprout + True 1.65x Optical Magnifying Lens
    if (time >= 0.92 && time <= 3.24) {
      final spanX = math.min(w * 0.72, (isCompact ? 235.0 : 330.0) * sf);
      final spanY = math.min(h * 0.44, (isCompact ? 225.0 : 245.0) * sf);
      final maxHalfW = (isCompact ? 28.0 : 33.0) * sf;

      final leafGrowth = _easeOutCubic(_invLerp(0.92, 1.44, time));
      final leafFadeOut = 1.0 - _easeInOutCubic(_invLerp(2.86, 3.14, time));
      final lesionAlpha = _easeOutCubic(_invLerp(1.24, 1.56, time));
      final healWaveU = _invLerp(2.44, 2.94, time) * 1.25;

      _drawRiceLeaf(
        canvas,
        cx: cx,
        cy: cy,
        spanX: spanX,
        spanY: spanY,
        maxHalfW: maxHalfW,
        sf: sf,
        growth: leafGrowth,
        lesionAlpha: lesionAlpha,
        healWaveU: healWaveU,
        globalAlpha: leafFadeOut,
        magnified: false,
      );

      if (time >= 1.40) {
        final lensPop = _invLerp(1.40, 1.66, time);
        final lensMoveP = _easeInOutCubic(_invLerp(1.56, 2.66, time));
        final recenterP = _easeInOutCubic(_invLerp(2.66, 2.94, time));
        final contractP = _easeInCubic(_invLerp(2.94, 3.18, time));

        final uPos = _lerp(0.24, 0.74, lensMoveP);
        final spinePt = _leafPoint(uPos, cx, cy, spanX, spanY);
        final lx = _lerp(spinePt.x, cx, recenterP);
        final ly = _lerp(spinePt.y, cy, recenterP);

        final baseLensR = (isCompact ? 46.0 : 54.0) * sf;
        final lensScale = _spring(lensPop, stiffness: 12.5, damping: 5.6) *
            _lerp(1.0, 0.34, contractP);
        final lensR = math.max(0.5, baseLensR * lensScale);
        final lensAlpha = _invLerp(1.40, 1.50, time) * (1.0 - _invLerp(3.06, 3.20, time));

        if (lensAlpha > 0.005 && lensR > 1.5) {
          // Ambient lens drop shadow
          canvas.drawCircle(
            Offset(lx, ly + 8 * sf),
            lensR,
            Paint()
              ..color = const Color(0xFF063D29).withValues(alpha: 0.20 * lensAlpha)
              ..maskFilter = MaskFilter.blur(BlurStyle.normal, 14 * sf),
          );

          // Clipped optical aperture (1.65x magnification)
          final lensClip = Path()
            ..addOval(Rect.fromCircle(center: Offset(lx, ly), radius: math.max(1.0, lensR - 2.0)));
          canvas.save();
          canvas.clipPath(lensClip);

          final glassBg = Paint()
            ..shader = ui.Gradient.radial(
              Offset(lx - lensR * 0.25, ly - lensR * 0.25),
              lensR,
              [
                const Color(0xFFFFFFFF).withValues(alpha: lensAlpha),
                const Color(0xFFEEF5E4).withValues(alpha: lensAlpha),
              ],
            );
          canvas.drawCircle(Offset(lx, ly), lensR, glassBg);

          if (leafFadeOut > 0.01) {
            canvas.save();
            canvas.translate(lx, ly);
            canvas.scale(1.65, 1.65);
            canvas.translate(-lx, -ly);
            _drawRiceLeaf(
              canvas,
              cx: cx,
              cy: cy,
              spanX: spanX,
              spanY: spanY,
              maxHalfW: maxHalfW,
              sf: sf,
              growth: leafGrowth,
              lesionAlpha: lesionAlpha,
              healWaveU: healWaveU,
              globalAlpha: leafFadeOut * lensAlpha,
              magnified: true,
            );
            canvas.restore();
          }

          if (time >= 1.58 && time <= 2.78) {
            final sweepCycle = ((time - 1.58) * 1.15) % 1.0;
            final sy = ly - lensR + sweepCycle * (lensR * 2.0);
            final beamRect = Rect.fromLTWH(lx - lensR, sy - 14 * sf, lensR * 2.0, 28 * sf);
            final beamPaint = Paint()
              ..shader = ui.Gradient.linear(
                Offset(lx, sy - 14 * sf),
                Offset(lx, sy + 14 * sf),
                [
                  const Color(0xFFE7BD50).withValues(alpha: 0.0),
                  const Color(0xFFF7DF8A).withValues(alpha: 0.55 * lensAlpha),
                  const Color(0xFFE7BD50).withValues(alpha: 0.0),
                ],
                const [0.0, 0.5, 1.0],
              );
            canvas.drawRect(beamRect, beamPaint);

            canvas.drawLine(
              Offset(lx - lensR, sy),
              Offset(lx + lensR, sy),
              Paint()
                ..strokeWidth = 1.6 * sf
                ..color = const Color(0xFFF7DF8A).withValues(alpha: 0.95 * lensAlpha),
            );
          }

          // Specular glass crescent reflection
          canvas.drawArc(
            Rect.fromCircle(center: Offset(lx, ly), radius: math.max(1.0, lensR - 7.5 * sf)),
            math.pi * 1.08,
            math.pi * 0.34,
            false,
            Paint()
              ..style = PaintingStyle.stroke
              ..strokeCap = StrokeCap.round
              ..strokeWidth = 3.2 * sf
              ..color = const Color(0xFFFFFFFF).withValues(alpha: 0.78 * lensAlpha),
          );

          canvas.restore(); // End lens clip

          // Sleek forest-green magnifying handle at 45 deg (retracts on recenter)
          final handleLen = (isCompact ? 24.0 : 29.0) *
              sf *
              (1.0 - _easeInOutCubic(recenterP)) *
              lensScale;
          if (handleLen > 1.5) {
            const angH = math.pi * 0.25;
            canvas.drawLine(
              Offset(lx + math.cos(angH) * (lensR + 1.5), ly + math.sin(angH) * (lensR + 1.5)),
              Offset(lx + math.cos(angH) * (lensR + handleLen), ly + math.sin(angH) * (lensR + handleLen)),
              Paint()
                ..style = PaintingStyle.stroke
                ..strokeCap = StrokeCap.round
                ..strokeWidth = 7.4 * sf * lensScale
                ..color = const Color(0xFF06472C).withValues(alpha: lensAlpha),
            );
          }

          // Optical lens bezel ring
          canvas.drawCircle(
            Offset(lx, ly),
            lensR,
            Paint()
              ..style = PaintingStyle.stroke
              ..strokeWidth = _lerp(5.0, 3.0, contractP) * sf
              ..color = const Color(0xFF06472C).withValues(alpha: lensAlpha),
          );
          canvas.drawCircle(
            Offset(lx, ly),
            math.max(1.0, lensR - 3.0 * sf),
            Paint()
              ..style = PaintingStyle.stroke
              ..strokeWidth = 1.1 * sf
              ..color = const Color(0xFF84CC16).withValues(alpha: 0.45 * lensAlpha),
          );

          // 3 viewfinder corner brackets (top-left, top-right, bottom-left)
          final brFade = (1.0 - recenterP) * _invLerp(1.50, 1.72, time);
          if (brFade > 0.01) {
            final box = lensR + 9.0 * sf;
            final seg = 10.5 * sf;
            final rCor = 4.5 * sf;
            const brCorners = [
              [-1.0, -1.0],
              [1.0, -1.0],
              [-1.0, 1.0],
            ];
            final brPaint = Paint()
              ..style = PaintingStyle.stroke
              ..strokeCap = StrokeCap.round
              ..strokeJoin = StrokeJoin.round
              ..strokeWidth = 2.4 * sf
              ..color = const Color(0xFF087443).withValues(alpha: brFade * lensAlpha);
            for (final c in brCorners) {
              final bsx = c[0];
              final bsy = c[1];
              final p = Path()
                ..moveTo(lx + bsx * box, ly + bsy * (box - seg))
                ..lineTo(lx + bsx * box, ly + bsy * (box - rCor))
                ..quadraticBezierTo(
                  lx + bsx * box,
                  ly + bsy * box,
                  lx + bsx * (box - rCor),
                  ly + bsy * box,
                )
                ..lineTo(lx + bsx * (box - seg), ly + bsy * box);
              canvas.drawPath(p, brPaint);
            }
          }
        }
      }

      // Clean floating diagnostic status pill at bottom
      if (time >= 1.56 && time <= 2.98) {
        final pillIn = _easeOutCubic(_invLerp(1.56, 1.76, time));
        final pillOut = 1.0 - _easeInOutCubic(_invLerp(2.78, 2.98, time));
        final pa = pillIn * pillOut;
        if (pa > 0.01) {
          var label = 'Scanning Rice Leaf\u2026';
          var dotCol = const Color(0xFF087443);
          if (time >= 1.76 && time < 2.18) {
            label = 'Leaf Blast \u00b7 Spotting';
            dotCol = const Color(0xFFD97706);
          } else if (time >= 2.18 && time < 2.54) {
            label = 'Severity Check \u00b7 Mild';
            dotCol = const Color(0xFFCA8A04);
          } else if (time >= 2.54) {
            label = 'Diagnosis Ready \u00b7 98%';
            dotCol = const Color(0xFF16A34A);
          }

          final tp = TextPainter(
            text: TextSpan(
              text: label,
              style: TextStyle(
                fontSize: 11.5 * sf,
                fontWeight: FontWeight.w700,
                color: const Color(0xFF163022).withValues(alpha: pa),
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout();

          final pillY = h - math.max(58.0, math.min(96.0, h * 0.12));
          final pw = tp.width + 32.0 * sf;
          final ph = 28.0 * sf;
          final pillRect = RRect.fromRectAndRadius(
            Rect.fromCenter(center: Offset(cx, pillY), width: pw, height: ph),
            Radius.circular(ph / 2.0),
          );

          canvas.drawRRect(
            pillRect.shift(Offset(0, 4 * sf)),
            Paint()
              ..color = const Color(0xFF063D29).withValues(alpha: 0.08 * pa)
              ..maskFilter = MaskFilter.blur(BlurStyle.normal, 8 * sf),
          );
          canvas.drawRRect(
            pillRect,
            Paint()..color = const Color(0xFFFFFFFF).withValues(alpha: 0.90 * pa),
          );
          canvas.drawRRect(
            pillRect,
            Paint()
              ..style = PaintingStyle.stroke
              ..strokeWidth = 1.0
              ..color = const Color(0xFF087443).withValues(alpha: 0.14 * pa),
          );

          canvas.drawCircle(
            Offset(cx - pw / 2.0 + 13.0 * sf, pillY),
            3.4 * sf,
            Paint()..color = dotCol.withValues(alpha: pa),
          );
          tp.paint(canvas, Offset(cx - pw / 2.0 + 22.0 * sf, pillY - tp.height / 2.0));
        }
      }
    }

    // PHASE 4 & 5: Golden Harvest Panicle Burst + Liquid-Glass Ripple + Brand Reveal
    if (time >= 3.08) {
      final maxR = math.min(math.min(w, h) * 0.44, (isCompact ? 168.0 : 225.0) * sf);
      final centerY = cy - 12.0 * sf;

      // 8 golden rice grains arcing gracefully outward
      final grainP = _invLerp(3.10, 3.92, time);
      if (grainP > 0.0 && grainP < 1.0) {
        final ge = _easeOutQuart(grainP);
        final ga = math.sin(math.min(grainP * 3.2, 1.0) * math.pi * 0.5) *
            math.pow(1.0 - grainP, 1.25).toDouble() *
            0.94;
        for (var gi = 0; gi < 8; gi++) {
          final baseAng = -math.pi * 0.75 + (gi / 8.0) * math.pi * 2.0 + ge * 0.35;
          final dist = _lerp(
            26.0 * sf,
            ((isCompact ? 104.0 : 142.0) + (gi % 2) * 16.0) * sf,
            ge,
          );
          final gxPos = cx + math.cos(baseAng) * dist;
          final gyPos = centerY + math.sin(baseAng) * dist;
          final gr = _lerp(1.05, 0.62, ge) * sf;

          canvas.save();
          canvas.translate(gxPos, gyPos);
          canvas.rotate(baseAng + math.pi * 0.5);
          final grainPaint = Paint()
            ..shader = ui.Gradient.linear(
              const Offset(-5, -5),
              const Offset(5, 5),
              [
                const Color(0xFFF7DF8A).withValues(alpha: ga),
                const Color(0xFFEAB308).withValues(alpha: ga),
                const Color(0xFFC98212).withValues(alpha: ga),
              ],
              const [0.0, 0.55, 1.0],
            );
          canvas.drawOval(
            Rect.fromCenter(center: Offset.zero, width: 8.0 * gr, height: 17.2 * gr),
            grainPaint,
          );
          canvas.restore();
        }
      }

      // Staggered concentric refractive shockwave rings
      for (final rg in _rings) {
        final rp = _invLerp(3.10 + rg.delay, 3.10 + rg.delay + rg.dur, time);
        if (rp <= 0.0 || rp >= 1.0) continue;
        final eased = _easeOutQuart(rp);
        final rad = _lerp(10.0 * sf, maxR * rg.scale, eased);
        final fade = math.sin(math.min(rp * 3.5, 1.0) * math.pi * 0.5) *
            math.pow(1.0 - rp, 1.5).toDouble();
        canvas.drawCircle(
          Offset(cx, centerY),
          rad,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = _lerp(rg.wStart, rg.wEnd, eased) * sf
            ..color = rg.color.withValues(alpha: (rg.alpha * fade).clamp(0.0, 1.0)),
        );
      }

      // Elevated soft white squircle tile behind emblem
      final tileP = _invLerp(3.44, 3.92, time);
      if (tileP > 0.005) {
        final te = _easeOutCubic(tileP);
        final tileSize = (isCompact ? 114.0 : 132.0) * sf * _lerp(0.88, 1.0, te);
        final tileRect = RRect.fromRectAndRadius(
          Rect.fromCenter(center: Offset(cx, centerY), width: tileSize, height: tileSize),
          Radius.circular(tileSize * 0.26),
        );

        canvas.drawRRect(
          tileRect.shift(Offset(0, 10 * sf)),
          Paint()
            ..color = const Color(0xFF063D29).withValues(alpha: 0.12 * te)
            ..maskFilter = MaskFilter.blur(BlurStyle.normal, 18 * sf),
        );
        canvas.drawRRect(
          tileRect,
          Paint()
            ..shader = ui.Gradient.linear(
              Offset(cx, centerY - tileSize / 2.0),
              Offset(cx, centerY + tileSize / 2.0),
              [
                const Color(0xFFFFFFFF).withValues(alpha: te),
                const Color(0xFFF4F8EF).withValues(alpha: te),
              ],
            ),
        );
        canvas.drawRRect(
          tileRect,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.0
            ..color = const Color(0xFF087443).withValues(alpha: 0.08 * te),
        );
      }

      // Emblem springs up inside the blooming wave
      final popBackP = _invLerp(3.16, 3.76, time);
      if (popBackP > 0.005) {
        final s = _spring(popBackP, stiffness: 12.2, damping: 5.4);
        final drawSz = (isCompact ? 86.0 : 98.0) * sf * s;
        _drawLogo(canvas, cx, centerY, drawSz, _invLerp(3.16, 3.30, time));
      }

      // Wordmark "Oryzatix" + subtitle
      final wordP = _invLerp(3.76, 4.20, time);
      if (wordP > 0.005) {
        final we = _easeOutCubic(wordP);
        final wordY = cy + (isCompact ? 74.0 : 84.0) * sf + _lerp(8.0 * sf, 0.0, we);

        final wordTp = TextPainter(
          text: TextSpan(
            style: TextStyle(
              fontSize: (isCompact ? 24.0 : 28.0) * sf,
              fontWeight: FontWeight.w700,
              letterSpacing: -0.2,
            ),
            children: [
              TextSpan(
                text: 'Oryzati',
                style: TextStyle(color: const Color(0xFF063D29).withValues(alpha: we)),
              ),
              TextSpan(
                text: 'x',
                style: TextStyle(color: const Color(0xFF087443).withValues(alpha: we)),
              ),
            ],
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        wordTp.paint(canvas, Offset(cx - wordTp.width / 2.0, wordY - wordTp.height / 2.0));

        final subP = _easeOutCubic(_invLerp(3.92, 4.30, time));
        if (subP > 0.01) {
          final subTp = TextPainter(
            text: TextSpan(
              text: 'RICE LEAF AI \u00b7 FIELD DIAGNOSTICS',
              style: TextStyle(
                fontSize: (isCompact ? 10.0 : 11.0) * sf,
                fontWeight: FontWeight.w600,
                letterSpacing: 1.1,
                color: const Color(0xFF4F6157).withValues(alpha: subP * 0.72),
              ),
            ),
            textDirection: TextDirection.ltr,
          )..layout();
          subTp.paint(
            canvas,
            Offset(cx - subTp.width / 2.0, wordY + 22.0 * sf - subTp.height / 2.0),
          );
        }
      }
    }
  }

  @override
  bool shouldRepaint(covariant _LivingLeafPainter oldDelegate) {
    return oldDelegate.time != time || oldDelegate.logoImage != logoImage;
  }
}
