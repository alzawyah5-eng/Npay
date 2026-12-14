import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/shared/date_wheel_picker.dart';

void main() {
  testWidgets('date wheel snaps, confirms the selected day and cancels', (
    tester,
  ) async {
    DateTime? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                result = await showNpayDateWheel(
                  context,
                  initialDate: DateTime(2026, 12, 14, 18),
                  firstDate: DateTime(2026, 12, 1),
                  lastDate: DateTime(2026, 12, 14, 12),
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await tester.drag(find.text('14'), const Offset(0, 44));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(result, DateTime(2026, 12, 13));

    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(result, isNull);
  });
}
