import 'package:material_ui/material_ui.dart';

class NpayBrand extends StatelessWidget {
  const NpayBrand({super.key, this.width = 132});

  final double width;

  @override
  Widget build(BuildContext context) => Image.asset(
    Theme.of(context).colorScheme.surface.computeLuminance() < 0.4
        ? 'assets/branding/npay-agent-logo-reverse.png'
        : 'assets/branding/npay-agent-logo.png',
    width: width,
    height: width * 640 / 1800,
    fit: BoxFit.contain,
    semanticLabel: 'Npay Agent',
    matchTextDirection: false,
  );
}
