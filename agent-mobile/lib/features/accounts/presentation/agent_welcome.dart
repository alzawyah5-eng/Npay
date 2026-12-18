import 'dart:math' as math;
import 'dart:ui' show PathMetric;

import 'package:material_ui/material_ui.dart';

import '../../../shared/npay_brand.dart';
import '../../../shared/npay_icon.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart' show tr;

class AgentWelcome extends StatefulWidget {
  const AgentWelcome({super.key, required this.onSignIn});
  final VoidCallback onSignIn;

  @override
  State<AgentWelcome> createState() => _AgentWelcomeState();
}

class _AgentWelcomeState extends State<AgentWelcome>
    with SingleTickerProviderStateMixin {
  late final flight = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 6),
  );
  bool started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      flight.value = 1;
    } else if (!started) {
      flight.forward();
    }
    started = true;
  }

  @override
  void dispose() {
    flight.dispose();
    super.dispose();
  }

  Future<void> tour() async {
    final resume = flight.isAnimating;
    flight.stop();
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => const _WelcomeTour(),
    );
    if (mounted && resume && !MediaQuery.disableAnimationsOf(context)) {
      flight.forward();
    }
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final mode = dark ? 'dark' : 'light';
    final base = dark ? const Color(0xff082d25) : const Color(0xff103f32);
    const cream = Color(0xfff5f3e8);
    return Scaffold(
      backgroundColor: base,
      body: LayoutBuilder(
        builder: (context, layout) {
          final height = (layout.maxHeight * .56)
              .clamp(285.0, 560.0)
              .toDouble();
          return SingleChildScrollView(
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: 580,
                  minHeight: layout.maxHeight,
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    SizedBox(
                      height: height,
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          Image.asset(
                            'assets/branding/welcome/sky-$mode.webp',
                            fit: BoxFit.cover,
                            excludeFromSemantics: true,
                          ),
                          DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: [base.withValues(alpha: 0), base],
                                stops: const [.82, 1],
                              ),
                            ),
                          ),
                          _WelcomeFlight(flight: flight, dark: dark),
                          const SafeArea(
                            bottom: false,
                            child: Align(
                              alignment: AlignmentDirectional.topStart,
                              child: Padding(
                                padding: EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 8,
                                ),
                                child: NpayBrand(width: 105),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    SafeArea(
                      top: false,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(24, 12, 24, 18),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              tr(
                                context,
                                'Welcome to Npay.',
                                'مرحباً بك في Npay.',
                              ),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: cream,
                                fontSize: 34,
                                fontWeight: FontWeight.w700,
                                height: 1.2,
                              ),
                            ),
                            const SizedBox(height: 10),
                            Text(
                              tr(
                                context,
                                'Verify customers, send money and track transfers in one place.',
                                'تحقّق من هوية العملاء وأرسل الحوالات وتابعها من مكان واحد.',
                              ),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: cream,
                                fontSize: 16,
                                height: 1.5,
                              ),
                            ),
                            const SizedBox(height: 24),
                            FilledButton.icon(
                              key: const ValueKey('welcome-sign-in'),
                              onPressed: widget.onSignIn,
                              style: FilledButton.styleFrom(
                                backgroundColor: cream,
                                foregroundColor: base,
                                minimumSize: const Size(0, 52),
                              ),
                              icon: const NpayIcon(NpayArt.security, size: 26),
                              label: Text(
                                tr(context, 'Sign in', 'تسجيل الدخول'),
                              ),
                            ),
                            TextButton.icon(
                              onPressed: tour,
                              style: TextButton.styleFrom(
                                foregroundColor: cream,
                              ),
                              icon: const NpayIcon(
                                NpayArt.guidedPractice,
                                size: 24,
                              ),
                              label: Text(
                                tr(
                                  context,
                                  'How it works',
                                  'كيف يعمل التطبيق؟',
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _WelcomeFlight extends StatelessWidget {
  const _WelcomeFlight({required this.flight, required this.dark});
  final Animation<double> flight;
  final bool dark;

  // Design coordinates shared with the HTML flight. The rear fold is attached
  // to the growing end of the trail as the aircraft turns around the loop.
  static final PathMetric route =
      (Path()
            ..moveTo(42, 292)
            ..cubicTo(102, 278, 212, 238, 157, 210)
            ..cubicTo(107, 184, 80, 273, 151, 275)
            ..cubicTo(214, 277, 257, 197, 194, 196)
            ..cubicTo(165, 195, 108, 181, 138, 167))
          .computeMetrics()
          .first;
  static double smooth(double t) => t * t * (3 - 2 * t);

  @override
  Widget build(BuildContext context) {
    // Visible bounds (alpha >= 50%) in the original, unmodified PNGs.
    final crop = dark
        ? const Rect.fromLTWH(17, 28, 1721, 859)
        : const Rect.fromLTWH(18, 32, 1717, 852);
    final sourceWidth = dark ? 1754.0 : 1752.0;
    final mode = dark ? 'dark' : 'light';
    return ExcludeSemantics(
      child: FittedBox(
        fit: BoxFit.contain,
        child: SizedBox(
          width: 390,
          height: 380,
          child: AnimatedBuilder(
            animation: flight,
            child: Image.asset(
              'assets/branding/welcome/rocket-$mode.png',
              fit: BoxFit.fill,
            ),
            builder: (context, image) {
              final t = smooth(flight.value);
              final distance = t * route.length;
              final tangent = route.getTangentForOffset(distance)!;
              final settle = smooth(((t - .78) / .22).clamp(0.0, 1.0));
              final pitch = tangent.vector.direction;
              final turn = -.43 - pitch;
              final rotation =
                  pitch +
                  .43 +
                  math.atan2(math.sin(turn), math.cos(turn)) * settle;
              final width =
                  56 + 170 * smooth(((t - .72) / .28).clamp(0.0, 1.0));
              final height = width * .5;
              return Stack(
                clipBehavior: Clip.none,
                children: [
                  Positioned.fill(
                    child: CustomPaint(
                      painter: _TrailPainter(route, distance, dark),
                    ),
                  ),
                  Positioned(
                    left: tangent.position.dx,
                    top: tangent.position.dy,
                    child: Transform.rotate(
                      alignment: Alignment.topLeft,
                      angle: rotation,
                      child: Transform.translate(
                        offset: Offset(-width * .22, -height * .9),
                        child: SizedBox(
                          width: width,
                          height: height,
                          child: Stack(
                            clipBehavior: Clip.none,
                            children: [
                              Positioned(
                                left: -width * crop.left / crop.width,
                                top: -height * crop.top / crop.height,
                                width: width * sourceWidth / crop.width,
                                height: height * 897 / crop.height,
                                child: image!,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _TrailPainter extends CustomPainter {
  const _TrailPainter(this.route, this.distance, this.dark);
  final PathMetric route;
  final double distance;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = dark ? const Color(0xffefd18e) : const Color(0xffaa7d34);
    final origin = route.getTangentForOffset(0)!.position;
    canvas.drawCircle(origin, 3, paint);
    canvas.drawCircle(
      origin,
      6,
      paint
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1,
    );
    paint.style = PaintingStyle.fill;
    for (double d = 10; d < distance; d += 5.9) {
      canvas.drawCircle(route.getTangentForOffset(d)!.position, 1.1, paint);
    }
  }

  @override
  bool shouldRepaint(_TrailPainter old) =>
      old.distance != distance || old.dark != dark;
}

class _WelcomeTour extends StatefulWidget {
  const _WelcomeTour();
  @override
  State<_WelcomeTour> createState() => _WelcomeTourState();
}

class _WelcomeTourState extends State<_WelcomeTour> {
  static const steps = [
    (
      NpayArt.kycVerification,
      'Verify a customer',
      'تحقّق من هوية العميل',
      'Scan both sides of the Emirates ID and review the customer’s details.',
      'امسح وجهي بطاقة الهوية الإماراتية وراجع بيانات العميل.',
    ),
    (
      NpayArt.sendMoney,
      'Prepare a transfer',
      'جهّز حوالة',
      'Check the recipient, transfer fee and payout amount with the customer.',
      'راجع بيانات المستفيد والرسوم والمبلغ الذي سيستلمه مع العميل.',
    ),
    (
      NpayArt.transactions,
      'Track the transfer',
      'تتبّع الحوالة',
      'Check the transfer status and share the receipt when the money arrives.',
      'تابع حالة الحوالة وشارك الإيصال عند وصول المبلغ.',
    ),
  ];
  int page = 0;

  @override
  Widget build(BuildContext context) {
    final step = steps[page];
    final last = page == steps.length - 1;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  tr(
                    context,
                    'Step ${page + 1} of 3',
                    'الخطوة ${page + 1} من 3',
                  ),
                ),
                const CloseButton(),
              ],
            ),
            NpayIcon(step.$1, size: 86),
            Text(
              tr(context, step.$2, step.$3),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Text(tr(context, step.$4, step.$5), textAlign: TextAlign.center),
            const SizedBox(height: 20),
            Row(
              children: [
                if (page > 0)
                  TextButton(
                    onPressed: () => setState(() => page--),
                    child: Text(tr(context, 'Back', 'السابق')),
                  ),
                Expanded(
                  child: FilledButton(
                    onPressed: () {
                      if (last) {
                        Navigator.pop(context);
                      } else {
                        setState(() => page++);
                      }
                    },
                    child: Text(
                      last
                          ? tr(context, 'Done', 'تم')
                          : tr(context, 'Next', 'التالي'),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
