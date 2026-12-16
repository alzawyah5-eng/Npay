import '../../../shared/npay_icon.dart';
import 'package:material_ui/material_ui.dart';
import '../data/finxplor_repository.dart';

final _brands = {
  RegExp(r'\bbkash\b'): ('bkash', 'bKash'),
  RegExp(r'\bgcash\b'): ('gcash', 'GCash'),
  RegExp(r'\bupi\b|\bunified payments interface\b'): ('upi', 'UPI'),
  RegExp(r'\bjanata\b'): ('janata', 'Janata Bank'),
  RegExp(r'\bjazz\s*cash\b'): ('jazzcash', 'JazzCash'),
  RegExp(r'\beasy\s*paisa\b'): ('easypaisa', 'Easypaisa'),
  RegExp(r'\bsbi\b|\bstate bank of india\b'): ('sbi', 'SBI Bank'),
};

Widget _providerLogo(BuildContext context, String asset, String name) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  final colors = Theme.of(context).colorScheme;
  return Container(
    width: 58,
    height: 58,
    padding: const EdgeInsets.all(5),
    decoration: BoxDecoration(
      color: dark ? const Color(0xffe9f0e8) : colors.surface,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(
        color: dark ? const Color(0x6695b6a1) : colors.outlineVariant,
      ),
      boxShadow: dark
          ? const [
              BoxShadow(
                color: Color(0x26000000),
                blurRadius: 8,
                offset: Offset(0, 2),
              ),
            ]
          : null,
    ),
    child: ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: Image.asset(
        'assets/branding/payment-providers/$asset.png',
        width: 48,
        height: 48,
        fit: BoxFit.contain,
        semanticLabel: name,
      ),
    ),
  );
}

Widget walletDeliveryLogo(BuildContext context, String name) =>
    _providerLogo(context, name.toLowerCase(), name);

Widget? deliveryLogo(BuildContext context, TransferOption option) {
  final label = ('${option.method} ${option.institution}')
      .toLowerCase()
      .replaceAll(RegExp('[^a-z0-9]+'), ' ');
  for (final brand in _brands.entries) {
    if (brand.key.hasMatch(label)) {
      final (asset, name) = brand.value;
      return _providerLogo(context, asset, name);
    }
  }
  return null;
}

Widget deliveryMethodIcon(BuildContext context, TransferOption option) {
  final logo = deliveryLogo(context, option);
  if (logo != null) return logo;
  final method = option.method.toLowerCase();
  final art = method.contains('cash') || method.contains('cotc')
      ? NpayArt.cashPayout
      : method.contains('wallet')
      ? NpayArt.mobileWallet
      : NpayArt.bankTransfer;
  return NpayIcon(art, size: 40);
}
