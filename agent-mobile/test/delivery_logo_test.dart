import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/features/transfers/data/finxplor_repository.dart';
import 'package:npay_agent/features/transfers/presentation/delivery_logo.dart';
import 'package:npay_agent/shared/npay_icon.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final brightness in Brightness.values) {
    testWidgets('operation artwork renders in $brightness', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(brightness: brightness),
          home: Wrap(
            children: [for (final art in NpayArt.values) NpayIcon(art)],
          ),
        ),
      );
      for (final art in NpayArt.values) {
        final icon = find.byWidgetPredicate(
          (w) => w is NpayIcon && w.art == art,
        );
        final image = tester.widget<Image>(
          find.descendant(of: icon, matching: find.byType(Image)),
        );
        expect(image.excludeFromSemantics, isTrue);
        expect(
          (image.image as AssetImage).assetName,
          'assets/branding/operations/${brightness == Brightness.dark ? 'dark_theme' : 'light_theme'}/${art.file}.webp',
        );
      }
      expect(tester.takeException(), isNull);
    });
  }
  test('all operation artwork ships in the Flutter asset bundle', () async {
    for (final art in NpayArt.values) {
      for (final theme in ['light_theme', 'dark_theme']) {
        expect(
          (await rootBundle.load(
            'assets/branding/operations/$theme/${art.file}.webp',
          )).lengthInBytes,
          greaterThan(0),
        );
      }
    }
  });
  testWidgets('delivery options resolve to their bundled provider artwork', (
    tester,
  ) async {
    for (final (method, institution, asset) in [
      ('Wallet', 'bKash', 'bkash'),
      ('Wallet', 'GCash', 'gcash'),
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
      }, country: TransferCountry.india);
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => deliveryMethodIcon(context, option),
          ),
        ),
      );
      final image = tester.widget<Image>(find.byType(Image));
      final path = (image.image as AssetImage).assetName;
      expect(path, 'assets/branding/payment-providers/$asset.png');
      expect(
        await tester.runAsync(
          () async => (await rootBundle.load(path)).lengthInBytes,
        ),
        greaterThan(0),
      );
    }
  });
}
