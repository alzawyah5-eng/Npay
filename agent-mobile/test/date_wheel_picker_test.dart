import 'package:flutter_test/flutter_test.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show CupertinoPicker;
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/shared/date_wheel_picker.dart';

void main() {
  testWidgets('wraps day and month independently and clamps leap days', (
    tester,
  ) async {
    DateTime? result;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              result = await showNpayDateWheel(
                context,
                title: 'Through',
                initialDate: DateTime(2024, 12, 31),
                firstDate: DateTime(2024),
                lastDate: DateTime(2025, 12, 31),
              );
            },
            child: const Text('Open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    expect(find.text('Through'), findsOneWidget);
    Future<void> move(int column, int rows) async {
      final wheel = tester.widget<CupertinoPicker>(
        find.byType(CupertinoPicker).at(column),
      );
      final controller = wheel.scrollController!;
      controller.jumpToItem(controller.selectedItem + rows);
      await tester.pumpAndSettle();
    }

    await move(0, 1); // December 31 to December 1.
    await move(1, 1); // December to January in the same year.
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(result, DateTime(2024, 1, 1));
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await move(1, 2); // December 31 to February 29.
    await move(2, 1);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();
    expect(result, DateTime(2025, 2, 28));
  });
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
