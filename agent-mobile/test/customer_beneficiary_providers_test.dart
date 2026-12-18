import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/core/agent_theme.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/agent_workspace/presentation/beneficiaries.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    await (FontLoader(
      'Manrope',
    )..addFont(rootBundle.load('assets/fonts/Manrope-Variable.ttf'))).load();
  });
  const routes = [
    ('UPI', 'UPI', 'INR', 'Beneficiary UPI ID', 'recipient@bank'),
    (
      'STATE BANK OF INDIA',
      'BankAccount',
      'INR',
      'Beneficiary bank account number',
      '987654321',
    ),
    ('Janata Bank', 'COTC', 'BDT', 'Cash pickup contact number', '01234567890'),
    (
      'JazzCash',
      'BankAccount',
      'PKR',
      'Beneficiary wallet mobile number',
      '03012345678',
    ),
    (
      'EasyPaisa',
      'BankAccount',
      'PKR',
      'Beneficiary wallet mobile number',
      '03123456789',
    ),
  ];
  for (final (index, route) in routes.indexed) {
    testWidgets('Customer directory saves and reloads ${route.$1}', (
      tester,
    ) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(360, 720);
      tester.view.padding = const FakeViewPadding(bottom: 32);
      addTearDown(tester.view.reset);
      final records = <Map<String, dynamic>>[];
      String? selectedId;
      final api = NpayApi(
        client: MockClient((req) async {
          final path = req.url.path;
          Object result;
          if (path.endsWith('/routes')) {
            result = {
              'options': [
                if (index == 1)
                  {
                    'optionId': 'other-branch',
                    'currency': 'INR',
                    'deliveryMethod': 'BankAccount',
                    'label': 'STATE BANK OF INDIA',
                    'branch': 'West',
                  },
                for (final (i, r) in routes.indexed)
                  {
                    'optionId': 'p$i',
                    'currency': r.$3,
                    'deliveryMethod': r.$2,
                    'label': r.$1,
                    'branch': 'Main',
                  },
              ],
            };
          } else if (path.endsWith('/one/recipients') && req.method == 'POST') {
            final body = jsonDecode(req.body);
            final editing = body['replacesId'] != null;
            expect(body, {
              'optionId': 'p$index',
              'legalName': editing ? 'Updated Recipient' : 'Test Recipient',
              if (editing) 'replacesId': 'saved',
              'reference': route.$5,
            });
            if (editing) records.clear();
            records.add({
              'id': editing ? 'updated' : 'saved',
              'customerId': 'one',
              'optionId': body['optionId'],
              'legalName': body['legalName'],
              'maskedReference': '•••• 1234',
            });
            result = records.single;
          } else if (path.endsWith('/one/recipients/saved/edit')) {
            expect(req.url.queryParameters['optionId'], 'p$index');
            result = {...records.single, 'reference': route.$5};
          } else {
            expect(
              path,
              anyOf(
                endsWith('/one/beneficiaries'),
                endsWith('/one/recipients'),
              ),
            );
            result = {
              'customerId': 'one',
              'items': path.endsWith('/recipients') ? records : [],
            };
          }
          return http.Response(
            jsonEncode(result),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        }),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          theme: agentTheme(),
          home: BeneficiariesPage(
            AgentWorkspaceRepository(api),
            'one',
            selectForTransfer: index == 1,
            onDeliverySelected: (entry, beneficiary) async {
              expect(entry.option.id, 'p$index');
              expect(beneficiary.savedId, records.single['id']);
              selectedId = beneficiary.savedId;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      Future<void> press(String text) async {
        final item = find.text(text).first;
        await tester.ensureVisible(item);
        await tester.pumpAndSettle();
        await tester.tap(item);
        await tester.pumpAndSettle();
      }

      await press('Add beneficiary');
      if (index == 0) {
        expect(find.textContaining('Bangladesh'), findsNothing);
        final first = tester.getTopLeft(find.text('bKash')).dx;
        final firstTile = find.widgetWithText(ListTile, 'bKash');
        final height = tester.getSize(firstTile).height;
        for (final provider in [
          'Janata Bank',
          'UPI',
          'SBI Bank',
          'JazzCash',
          'Easypaisa',
          'GCash',
        ]) {
          await tester.scrollUntilVisible(find.text(provider), 120);
          expect(tester.getTopLeft(find.text(provider)).dx, first);
          expect(
            tester.getSize(find.widgetWithText(ListTile, provider)).height,
            height,
            reason: provider,
          );
        }
        expect(
          tester.getBottomRight(find.widgetWithText(ListTile, 'GCash')).dy,
          lessThanOrEqualTo(720 - 32),
        );
        await tester.drag(find.byType(ListView).last, const Offset(0, 900));
        await tester.pumpAndSettle();
      }
      final label = [
        'UPI',
        'SBI Bank',
        'Janata Bank',
        'JazzCash',
        'Easypaisa',
      ][index];
      await tester.scrollUntilVisible(find.text(label), 180);
      final tile = find
          .ancestor(of: find.text(label), matching: find.byType(ListTile))
          .first;
      expect(
        find.descendant(of: tile, matching: find.byType(Image)),
        findsOneWidget,
      );
      await press(label);
      if (index == 1) {
        expect(find.text('Choose a branch'), findsOneWidget);
        await tester.enterText(find.byType(TextField), 'Main');
        await tester.pumpAndSettle();
        expect(find.text('West'), findsNothing);
        await tester.tap(find.widgetWithText(ListTile, 'Main'));
        await tester.pumpAndSettle();
      }
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Beneficiary legal name'),
        'Test Recipient',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, route.$4),
        route.$5,
      );
      await press(index == 1 ? 'Continue to amount' : 'Save beneficiary');
      if (index == 1) expect(selectedId, 'saved');
      expect(find.text('Test Recipient'), findsOneWidget);
      expect(find.textContaining('Recipient ID'), findsNothing);
      expect(find.textContaining('•••• 1234'), findsOneWidget);
      final edit = find.byTooltip('Edit beneficiary');
      expect(edit, findsNothing);
      await press('Manage beneficiary');
      await tester.ensureVisible(edit);
      await tester.tap(edit);
      await tester.pumpAndSettle();
      expect(find.text('Test Recipient'), findsOneWidget);
      expect(find.text(route.$5), findsOneWidget);
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Beneficiary legal name'),
        'Updated Recipient',
      );
      await press('Save beneficiary');
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Updated Recipient'), findsOneWidget);
      expect(find.text('Test Recipient'), findsNothing);
    });
  }
}
