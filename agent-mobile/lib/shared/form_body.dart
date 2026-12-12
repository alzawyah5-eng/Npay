import 'package:material_ui/material_ui.dart';

class FormBody extends StatelessWidget {
  const FormBody({
    super.key,
    required this.children,
    this.padding = const EdgeInsets.all(24),
  });
  final List<Widget> children;
  final EdgeInsetsGeometry padding;
  @override
  Widget build(BuildContext context) => SafeArea(
    child: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520),
        child: ListView(
          padding: padding,
          children: [
            for (final child in children)
              Padding(padding: const EdgeInsets.only(bottom: 16), child: child),
          ],
        ),
      ),
    ),
  );
}
