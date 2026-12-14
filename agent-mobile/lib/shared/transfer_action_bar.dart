import 'package:material_ui/material_ui.dart';

class TransferActionBar extends StatelessWidget {
  const TransferActionBar({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
    child: SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
        child: SizedBox(width: double.infinity, child: child),
      ),
    ),
  );
}
