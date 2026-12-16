import 'dart:math' as math;
import 'package:material_ui/material_ui.dart';

import '../core/agent_theme.dart';

/// Responsive counterpart of the admin login's .signin-art and .engraving.
class NpayEngraving extends CustomPainter {
  const NpayEngraving.login({this.night = false}) : _balanceCard = false;
  const NpayEngraving.balance({this.night = false}) : _balanceCard = true;

  final bool _balanceCard;
  final bool night;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final bounds = Offset.zero & size;
    final background = night
        ? LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: _balanceCard
                ? const [Color(0xff194534), Color(0xff285a43)]
                : const [
                    Color(0xff0e1914),
                    Color(0xff192d22),
                    Color(0xff2e503c),
                  ],
          )
        : _balanceCard
        ? const LinearGradient(colors: [forest, Color(0xff204a36)])
        : const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xffe4f2d4), Color(0xffd5e9c6), Color(0xffb1d1a8)],
            stops: [.04, .49, 1],
          );
    canvas.drawRect(bounds, Paint()..shader = background.createShader(bounds));

    final width = size.width * (_balanceCard ? .9 : 1.59);
    final height = size.height * (_balanceCard ? 1.65 : .75);
    final region = Rect.fromLTWH(0, 0, width, height);
    canvas.save();
    canvas.clipRect(bounds);
    canvas.translate(
      size.width * (_balanceCard ? 1 : 1.32) - width / 2,
      size.height * (_balanceCard ? .55 : .875),
    );
    canvas.rotate(-24 * math.pi / 180);
    canvas.translate(-width / 2, -height / 2);
    canvas.clipRect(region);
    final ink = _balanceCard || night
        ? const Color(0x40c5e5c4)
        : const Color(0x52366640);
    final pen = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1
      ..shader = LinearGradient(
        begin: _balanceCard ? Alignment.centerLeft : Alignment.topCenter,
        end: _balanceCard ? Alignment.centerRight : Alignment.bottomCenter,
        colors: [ink.withAlpha(0), ink],
        stops: const [.03, .57],
      ).createShader(region);

    void rings(double x, double y, double first, double spacing) {
      final farX = width * math.max(x, 1 - x);
      final farY = height * math.max(y, 1 - y);
      final center = Offset(width * x, height * y);
      final path = Path();
      for (var radius = first; radius <= farX * math.sqrt2; radius += spacing) {
        path.addOval(
          Rect.fromCenter(
            center: center,
            width: radius * 2,
            height: radius * 2 * farY / farX,
          ),
        );
      }
      canvas.drawPath(path, pen);
    }

    rings(.82, .49, 10, 15);
    rings(.71, .58, 14, 20);
    canvas.restore();
  }

  @override
  bool shouldRepaint(NpayEngraving oldDelegate) =>
      _balanceCard != oldDelegate._balanceCard || night != oldDelegate.night;
}
