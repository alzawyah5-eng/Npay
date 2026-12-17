import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/agent_theme.dart';
import 'package:npay_agent/features/agent_workspace/presentation/transfer_filters.dart';

void main() {
  Future<void> open(
    WidgetTester tester,
    ValueChanged<Map<String, String>?> onClose, {
    Map<String, String> initial = const {},
    Size size = const Size(360, 800),
    double scale = 1,
    bool arabic = false,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        theme: agentTheme(
          brightness: arabic ? Brightness.dark : Brightness.light,
        ),
        locale: Locale(arabic ? 'ar' : 'en'),
        supportedLocales: const [Locale('en'), Locale('ar')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(scale)),
          child: child!,
        ),
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async => onClose(
                await showDialog<Map<String, String>>(
                  context: context,
                  builder: (_) => TransferFilters(initial),
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
  }

  testWidgets(
    'transfer filters align labels above controls and apply the original keys',
    (tester) async {
      Map<String, String>? result;
      await open(
        tester,
        (value) => result = value,
        initial: {'since': '2025-05-01T00:00:00Z'},
      );
      final controls = find.byType(InputDecorator);
      final labels = [
        'Status',
        'Destination route',
        'Customer reference',
        'From date (UTC)',
      ];
      expect(controls, findsNWidgets(4));
      for (var i = 0; i < labels.length; i++) {
        final label = tester.getRect(find.text(labels[i]));
        final field = tester.getRect(controls.at(i));
        expect(label.left, field.left);
        expect(label.bottom, lessThan(field.top));
        if (i > 0)
          expect(
            label.top,
            greaterThan(tester.getBottomLeft(controls.at(i - 1)).dy),
          );
      }
      await tester.tap(find.text('All').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Completed'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('All'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('India · Bank transfer / UPI'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('2025-05-01'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), 'invalid');
      await tester.tap(find.text('Apply'));
      await tester.pumpAndSettle();
      expect(find.text('Enter the Npay customer UUID'), findsOneWidget);
      const uuid = 'b9b1d152-fcdc-493c-9a64-c12b7aab00ae';
      await tester.enterText(find.byType(TextFormField), ' $uuid ');
      await tester.pumpAndSettle();
      expect(find.text('Enter the Npay customer UUID'), findsNothing);
      await tester.tap(find.text('Apply'));
      await tester.pumpAndSettle();
      expect(result, {
        'status': 'COMPLETED',
        'currency': 'INR',
        'customer': uuid,
        'since': '2025-05-01T00:00:00Z',
      });
    },
  );

  testWidgets(
    'long routes wrap and actions stay reachable with the keyboard open',
    (tester) async {
      Map<String, String>? result;
      await open(
        tester,
        (value) => result = value,
        initial: {'currency': 'INR', 'status': 'OUTCOME_UNKNOWN'},
        size: const Size(320, 600),
        scale: 1.6,
      );
      expect(tester.takeException(), isNull);
      expect(
        tester.getBottomLeft(find.text('India · Bank transfer / UPI')).dy,
        lessThan(tester.getTopLeft(find.text('Customer reference')).dy),
      );
      tester.view.viewInsets = const FakeViewPadding(bottom: 260);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byType(TextFormField));
      await tester.pumpAndSettle();
      expect(find.text('Apply').hitTestable(), findsOneWidget);
      await tester.tap(find.text('Clear'));
      await tester.pumpAndSettle();
      expect(result, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('Arabic filters use RTL and closing discards edits', (
    tester,
  ) async {
    final initial = {'currency': 'PHP'};
    Map<String, String>? result = initial;
    await open(
      tester,
      (value) => result = value,
      initial: initial,
      arabic: true,
    );
    expect(
      tester.getCenter(find.text('تطبيق')).dx,
      lessThan(tester.getCenter(find.text('مسح')).dx),
    );
    await tester.enterText(find.byType(TextFormField), 'test');
    await tester.tap(find.byType(CloseButton));
    await tester.pumpAndSettle();
    expect(result, isNull);
    expect(initial, {'currency': 'PHP'});
  });
}
