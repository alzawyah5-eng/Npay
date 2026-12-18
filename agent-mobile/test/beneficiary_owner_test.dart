import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/agent_workspace/presentation/beneficiaries.dart';

void main() {
  testWidgets(
    'Wallet recipients show names and masked endings without displaying IDs',
    (tester) async {
      const firstId = '01000000-0000-4000-8000-000000004567';
      const secondId = '02000000-0000-4000-8000-000000004567';
      final api = NpayApi(
        client: MockClient(
          (req) async => http.Response(
            jsonEncode({
              'customerId': 'owner',
              'items': [
                for (final id in [firstId, secondId])
                  {
                    'id': id,
                    'customerId': 'owner',
                    'route': 'BDT_BKASH',
                    'editable': true,
                    'maskedWallet': '**** 4567',
                    if (id == firstId) 'legalName': 'Test Recipient',
                    if (req.url.queryParameters['editId'] == id) ...{
                      'version': 1,
                      'walletRef': '+8801712344567',
                      'relationship': 'Family',
                      'purpose': 'Education',
                    },
                  },
              ],
            }),
            200,
          ),
        ),
      );
      addTearDown(api.close);
      await tester.pumpWidget(
        MaterialApp(
          home: BeneficiariesPage(
            AgentWorkspaceRepository(api),
            'owner',
            route: 'BDT_BKASH',
          ),
        ),
      );
      await tester.pumpAndSettle();
      final named = find.widgetWithText(ListTile, 'Test Recipient');
      final legacy = find.widgetWithText(
        ListTile,
        'Recipient name unavailable',
      );
      expect(legacy, findsOneWidget);
      expect(find.textContaining('**** 4567'), findsNWidgets(2));
      expect(find.textContaining(firstId), findsNothing);
      expect(find.textContaining(secondId), findsNothing);
      expect(find.byTooltip('Next page'), findsNothing);
      expect(find.byTooltip('Edit beneficiary'), findsNothing);
      await tester.tap(find.text('Manage beneficiary'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.descendant(
          of: named,
          matching: find.byTooltip('Edit beneficiary'),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(find.byType(TextField).first).controller!.text,
        'Test Recipient',
      );
      expect(find.text('+8801712344567'), findsOneWidget);
      expect(find.text('Family'), findsOneWidget);
      expect(find.text('Education'), findsOneWidget);
    },
  );

  testWidgets(
    'Mixed beneficiaries page together and actions use the visible recipient',
    (tester) async {
      final api = NpayApi(
        client: MockClient((req) async {
          final path = req.url.path;
          final wallet = path.endsWith('/beneficiaries');
          final response = path.endsWith('/routes')
              ? {
                  'options': [
                    {
                      'optionId': 'upi',
                      'currency': 'INR',
                      'deliveryMethod': 'UPI',
                      'label': 'UPI',
                      'branch': 'Anywhere',
                    },
                  ],
                }
              : {
                  'customerId': 'owner',
                  'items': [
                    for (var i = wallet ? 3 : 0; i < (wallet ? 12 : 3); i++)
                      {
                        'id': 'record-$i',
                        'legalName': 'Recipient $i',
                        'customerId': 'owner',
                        if (wallet) ...{
                          'route': 'BDT_BKASH',
                          'editable': true,
                          'version': 1,
                          if (req.url.queryParameters['editId'] == 'record-$i')
                            'walletRef': '+8801712344567',
                        } else ...{
                          'optionId': 'upi',
                          'maskedReference': '**** 4567',
                        },
                      },
                  ],
                };
          return http.Response(jsonEncode(response), 200);
        }),
      );
      addTearDown(api.close);
      WorkspaceRow? selected;
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => TextButton(
              child: const Text('Open'),
              onPressed: () async {
                selected = await Navigator.push<WorkspaceRow>(
                  context,
                  MaterialPageRoute(
                    builder: (_) => BeneficiariesPage(
                      AgentWorkspaceRepository(api),
                      'owner',
                      selectForTransfer: true,
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      Future<void> change(String tooltip) async {
        await tester.tap(find.byTooltip(tooltip));
        await tester.pumpAndSettle();
      }

      expect(find.text('Page 1 of 3'), findsOneWidget);
      expect(
        tester
            .widget<IconButton>(
              find.widgetWithIcon(IconButton, Icons.chevron_left),
            )
            .onPressed,
        isNull,
      );
      expect(find.text('Recipient 4'), findsOneWidget);
      expect(find.text('Recipient 5'), findsNothing);
      await change('Next page');
      expect(find.text('Page 2 of 3'), findsOneWidget);
      expect(find.text('Recipient 0'), findsNothing);
      await change('Next page');
      expect(find.text('Page 3 of 3'), findsOneWidget);
      expect(
        tester
            .widget<IconButton>(
              find.widgetWithIcon(IconButton, Icons.chevron_right),
            )
            .onPressed,
        isNull,
      );
      final last = find.widgetWithText(ListTile, 'Recipient 11');
      expect(find.byTooltip('Edit beneficiary'), findsNothing);
      await tester.ensureVisible(find.text('Manage beneficiary'));
      await tester.tap(find.text('Manage beneficiary'));
      await tester.pumpAndSettle();
      await change('Next page');
      await change('Next page');
      await tester.ensureVisible(last);
      await tester.tap(
        find.descendant(of: last, matching: find.byTooltip('Edit beneficiary')),
      );
      await tester.pumpAndSettle();
      expect(
        tester.widget<TextField>(find.byType(TextField).first).controller!.text,
        'Recipient 11',
      );
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      if (find.text('Page 1 of 3').evaluate().isNotEmpty) {
        await change('Next page');
      } else {
        await change('Previous page');
      }
      await tester.tap(find.text('Recipient 5'));
      await tester.pumpAndSettle();
      expect(selected?['id'], 'record-5');
    },
  );

  test('Saved delivery recipients need matching customer and option IDs', () {
    final data = {
      'customerId': 'two',
      'optionId': 'bank',
      'items': [
        {'customerId': 'one', 'optionId': 'bank'},
        {'customerId': 'two', 'optionId': 'bank'},
        {'customerId': 'two', 'optionId': 'other'},
        {'optionId': 'bank'},
      ],
    };
    expect(ownedBeneficiaries(data, 'one', optionId: 'bank'), isEmpty);
    expect(ownedBeneficiaries(data, 'two', optionId: 'other'), isEmpty);
    expect(ownedBeneficiaries(data, 'two', optionId: 'bank'), [
      {'customerId': 'two', 'optionId': 'bank'},
    ]);
    expect(ownedBeneficiaries({'items': data['items']}, 'two'), isEmpty);
  });

  testWidgets('Late or mixed recipient responses cannot cross customers', (
    tester,
  ) async {
    final slow = Completer<http.Response>();
    final api = NpayApi(
      client: MockClient((req) async {
        if (req.url.path.endsWith('/one/beneficiaries')) return slow.future;
        return http.Response(
          jsonEncode({
            'customerId': 'two',
            'items': [
              {
                'id': 'b',
                'customerId': 'two',
                'route': 'PHP_GCASH',
                'legalName': 'Right',
                'maskedWallet': '****1234',
              },
              {
                'id': 'a',
                'customerId': 'one',
                'route': 'PHP_GCASH',
                'legalName': 'Wrong',
              },
              {
                'id': 'c',
                'customerId': 'two',
                'route': 'BDT_BKASH',
                'legalName': 'Wrong route',
              },
            ],
          }),
          200,
        );
      }),
    );
    addTearDown(api.close);
    final repo = AgentWorkspaceRepository(api);
    Widget page(String owner) =>
        MaterialApp(home: BeneficiariesPage(repo, owner, route: 'PHP_GCASH'));
    await tester.pumpWidget(page('one'));
    await tester.pump();
    await tester.pumpWidget(page('two'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Right'), findsOneWidget);
    expect(find.textContaining('Recipient ID'), findsNothing);
    expect(find.text('Philippines · GCash'), findsNothing);
    expect(
      find.descendant(
        of: find.widgetWithText(ListTile, 'Right'),
        matching: find.textContaining('Philippines'),
      ),
      findsNothing,
    );
    expect(find.textContaining('Wrong'), findsNothing);
    slow.complete(
      http.Response(
        jsonEncode({
          'customerId': 'one',
          'items': [
            {
              'id': 'a',
              'customerId': 'one',
              'route': 'PHP_GCASH',
              'legalName': 'Late',
            },
          ],
        }),
        200,
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Right'), findsOneWidget);
    expect(find.textContaining('Late'), findsNothing);
  });
}
