import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/features/transfers/data/finxplor_repository.dart';
import 'package:npay_agent/features/transfers/presentation/delivery_logo.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('delivery options resolve to their bundled provider artwork', () async {
    for (final (method, institution, asset) in [
      ('BankAccount', 'Janata Bank PLC', 'janata'),
      ('Wallet', 'Jazz Cash', 'jazzcash'),
      ('Wallet', 'Easypaisa', 'easypaisa'),
      ('BankAccount', 'State Bank of India', 'sbi'),
      ('UPI', 'SBI', 'upi'),
    ]) {
      final option = TransferOption({
        'optionId': 'test',
        'deliveryMethod': method,
        'label': institution,
        'branch': '',
      });
      final image = deliveryLogo(option) as Image;
      final path = (image.image as AssetImage).assetName;
      expect(path, 'assets/branding/payment-providers/$asset.png');
      expect((await rootBundle.load(path)).lengthInBytes, greaterThan(0));
    }
  });
}
