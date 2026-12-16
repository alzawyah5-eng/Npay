// From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/blue-dragon-70
// MIT License, Copyright (c) Nawsome

import 'package:material_ui/material_ui.dart';

const _evergreen = Color(0xff174e3d);
const _ivory = Color(0xfff5f3e8);

class NpayLoader extends StatefulWidget {
  const NpayLoader({super.key}) : startup = false;
  const NpayLoader.startup({super.key}) : startup = true;

  final bool startup;

  @override
  State<NpayLoader> createState() => _NpayLoaderState();
}

class _NpayLoaderState extends State<NpayLoader> with TickerProviderStateMixin {
  late final _cycle = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 4),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _cycle.reset();
    } else if (!_cycle.isAnimating) {
      _cycle.repeat();
    }
  }

  @override
  void dispose() {
    _cycle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final diameter = widget.startup ? 160.0 : 72.0;
    final mark = Center(
      child: Semantics(
        label: Localizations.localeOf(context).languageCode == 'ar'
            ? 'جارٍ التحميل'
            : 'Loading',
        liveRegion: true,
        child: RepaintBoundary(
          child: CustomPaint(
            size: Size.square(diameter),
            painter: _MonogramPainter(
              _cycle,
              widget.startup ||
                      Theme.of(context).colorScheme.surface.computeLuminance() <
                          0.4
                  ? _ivory
                  : _evergreen,
            ),
          ),
        ),
      ),
    );
    return widget.startup ? ColoredBox(color: _evergreen, child: mark) : mark;
  }
}

class _MonogramPainter extends CustomPainter {
  _MonogramPainter(this.cycle, this.ink) : super(repaint: cycle);
  final Animation<double> cycle;
  final Color ink;

  // SVG coordinates in the reference's 1024 by 1024 view box.
  static final whole = Path()
    ..moveTo(208, 368)
    ..lineTo(368, 248)
    ..lineTo(368, 536)
    ..lineTo(656, 248)
    ..lineTo(816, 248)
    ..lineTo(816, 656)
    ..lineTo(656, 776)
    ..lineTo(656, 488)
    ..lineTo(368, 776)
    ..lineTo(208, 776)
    ..close();
  static final pieces = [
    Path()
      ..moveTo(208, 424.3)
      ..lineTo(208, 368)
      ..lineTo(368, 248)
      ..lineTo(368, 424.3)
      ..close(),
    Path()
      ..moveTo(479.7, 424.3)
      ..lineTo(613.6333, 290.3667)
      ..lineTo(613.6333, 424.3)
      ..close(),
    Path()
      ..moveTo(816, 424.3)
      ..lineTo(613.0333, 424.3)
      ..lineTo(613.0333, 290.9667)
      ..lineTo(656, 248)
      ..lineTo(816, 248)
      ..close(),
    Path()
      ..moveTo(410.9667, 600.3)
      ..lineTo(208, 600.3)
      ..lineTo(208, 423.7)
      ..lineTo(368, 423.7)
      ..lineTo(368, 536)
      ..lineTo(410.9667, 493.0333)
      ..close(),
    Path()
      ..moveTo(613.6333, 530.3667)
      ..lineTo(543.7, 600.3)
      ..lineTo(410.3667, 600.3)
      ..lineTo(410.3667, 493.6333)
      ..lineTo(480.3, 423.7)
      ..lineTo(613.6333, 423.7)
      ..close(),
    Path()
      ..moveTo(816, 600.3)
      ..lineTo(656, 600.3)
      ..lineTo(656, 488)
      ..lineTo(613.0333, 530.9667)
      ..lineTo(613.0333, 423.7)
      ..lineTo(816, 423.7)
      ..close(),
    Path()
      ..moveTo(410.9667, 733.0333)
      ..lineTo(368, 776)
      ..lineTo(208, 776)
      ..lineTo(208, 599.7)
      ..lineTo(410.9667, 599.7)
      ..close(),
    Path()
      ..moveTo(410.3667, 733.6333)
      ..lineTo(410.3667, 599.7)
      ..lineTo(544.3, 599.7)
      ..close(),
    Path()
      ..moveTo(816, 656)
      ..lineTo(656, 776)
      ..lineTo(656, 599.7)
      ..lineTo(816, 599.7)
      ..close(),
  ];

  // Each column is one simultaneous CSS keyframe for the nine paths above.
  static const stops = [
    0.16,
    0.22545455,
    0.29090909,
    0.35636364,
    0.42181818,
    0.48727273,
    0.55272727,
    0.61818182,
    0.68363636,
    0.74909091,
    0.81454545,
    0.88,
  ];
  static const rest = Offset(0, 0);
  static const left = Offset(-176, 0);
  static const right = Offset(176, 0);
  static const downRight = Offset(176, 176);
  static const down = Offset(0, 176);
  static const upLeft = Offset(-176, -176);
  static const up = Offset(0, -176);
  static const upRight = Offset(176, -176);
  static const downLeft = Offset(-176, 176);
  static const farLeft = Offset(-352, 0);
  static const tracks = [
    [
      rest,
      left,
      rest,
      rest,
      right,
      downRight,
      downRight,
      downRight,
      right,
      rest,
      left,
      rest,
    ],
    [
      rest,
      rest,
      right,
      rest,
      right,
      downRight,
      downRight,
      downRight,
      downRight,
      down,
      down,
      rest,
    ],
    [rest, left, left, rest, left, left, left, left, left, upLeft, up, rest],
    [rest, left, left, upLeft, up, rest, up, up, up, upLeft, left, rest],
    [
      rest,
      rest,
      rest,
      rest,
      right,
      right,
      right,
      right,
      right,
      upRight,
      up,
      rest,
    ],
    [
      rest,
      rest,
      left,
      left,
      rest,
      rest,
      rest,
      rest,
      down,
      downLeft,
      left,
      rest,
    ],
    [rest, right, right, right, rest, up, upRight, up, up, rest, right, rest],
    [rest, rest, left, upLeft, up, up, up, up, up, upRight, right, rest],
    [rest, left, left, rest, left, rest, rest, left, left, farLeft, left, rest],
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final phase = cycle.value;
    final paint = Paint()..color = ink;
    canvas.save();
    canvas.scale(size.width / 1024, size.height / 1024);
    if (phase <= stops.first || phase >= stops.last) {
      canvas.drawPath(whole, paint);
    } else {
      final end = stops.indexWhere((stop) => stop >= phase);
      final start = end - 1;
      final t = Curves.ease.transform(
        (phase - stops[start]) / (stops[end] - stops[start]),
      );
      for (var i = 0; i < pieces.length; i++) {
        final offset = Offset.lerp(tracks[i][start], tracks[i][end], t)!;
        canvas.save();
        canvas.translate(offset.dx, offset.dy);
        canvas.drawPath(pieces[i], paint);
        canvas.restore();
      }
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_MonogramPainter old) =>
      old.ink != ink || old.cycle != cycle;
}
