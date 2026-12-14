import 'package:material_ui/material_ui.dart';
import '../data/finxplor_repository.dart';

final _brands = {
  RegExp(r'\bupi\b|\bunified payments interface\b'): ('upi', 'UPI'),
  RegExp(r'\bjanata\b'): ('janata', 'Janata Bank'),
  RegExp(r'\bjazz\s*cash\b'): ('jazzcash', 'JazzCash'),
  RegExp(r'\beasy\s*paisa\b'): ('easypaisa', 'Easypaisa'),
  RegExp(r'\bsbi\b|\bstate bank of india\b'): ('sbi', 'SBI Bank'),
};

Widget? deliveryLogo(TransferOption option) {
  final label = ('${option.method} ${option.institution}')
      .toLowerCase()
      .replaceAll(RegExp('[^a-z0-9]+'), ' ');
  for (final brand in _brands.entries) {
    if (brand.key.hasMatch(label)) {
      final (asset, name) = brand.value;
      return Image.asset(
        'assets/branding/payment-providers/$asset.png',
        width: 52,
        height: 52,
        fit: BoxFit.contain,
        semanticLabel: name,
      );
    }
  }
  return null;
}
