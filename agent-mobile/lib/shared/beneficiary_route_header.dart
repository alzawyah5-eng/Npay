import 'package:material_ui/material_ui.dart';

class BeneficiaryRouteHeader extends StatelessWidget {
  const BeneficiaryRouteHeader({
    super.key,
    required this.name,
    required this.logo,
  });
  final String name;
  final Widget logo;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.colorScheme.secondaryContainer,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          children: [
            ExcludeSemantics(child: logo),
            const SizedBox(width: 12),
            Expanded(child: Text(name, style: theme.textTheme.titleMedium)),
          ],
        ),
      ),
    );
  }
}
