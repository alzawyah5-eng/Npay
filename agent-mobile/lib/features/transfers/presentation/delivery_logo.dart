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
  // The bundled artwork is centered on square white canvases. Give wide
  // wordmarks a landscape viewport while keeping taller marks fully visible.
  final wide = const {'gcash', 'bkash', 'sbi', 'upi'}.contains(asset);
  return Container(
    width: 68,
    height: 48,
    clipBehavior: Clip.antiAlias,
    padding: const EdgeInsets.all(4),
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(12),
    ),
    foregroundDecoration: BoxDecoration(
      borderRadius: BorderRadius.circular(12),
      border: Border.all(color: Theme.of(context).colorScheme.outlineVariant),
    ),
    child: AspectRatio(
      aspectRatio: wide ? 2 : 1.3,
      child: Image.asset(
        'assets/branding/payment-providers/$asset.png',
        fit: BoxFit.cover,
        semanticLabel: name,
      ),
    ),
  );
}

Widget walletDeliveryLogo(BuildContext context, String name) =>
    _providerLogo(context, name.toLowerCase(), name);

({String asset, String name})? deliveryBrand(TransferOption option) =>
    _deliveryBrand(option.method, option.institution);

({String asset, String name})? _deliveryBrand(
  String method,
  String institution,
) {
  final label = ('$method $institution').toLowerCase().replaceAll(
    RegExp('[^a-z0-9]+'),
    ' ',
  );
  for (final brand in _brands.entries) {
    if (brand.key.hasMatch(label)) {
      final (asset, name) = brand.value;
      return (asset: asset, name: name);
    }
  }
  return null;
}

String deliveryName(String method, String institution) {
  final brand = _deliveryBrand(method, institution);
  if (brand != null) return brand.name;
  if (institution.trim().isNotEmpty) return institution.trim();
  return switch (method) {
    'BankAccount' => 'Bank account',
    'COTC' => 'Cash pickup',
    _ => method,
  };
}

String deliveryRouteLabel(
  TransferCountry country,
  String method,
  String institution,
) => '${country.name} · ${deliveryName(method, institution)}';

extension TransferRouteLabel on TransferOption {
  String get routeLabel => deliveryRouteLabel(country, method, institution);
}

String walletRouteLabel(String route) => switch (route) {
  'PHP_GCASH' => 'Philippines · GCash',
  'BDT_BKASH' => 'Bangladesh · bKash',
  _ => throw ArgumentError.value(route, 'route'),
};

Widget? deliveryLogo(BuildContext context, TransferOption option) {
  final brand = deliveryBrand(option);
  return brand == null ? null : _providerLogo(context, brand.asset, brand.name);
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
