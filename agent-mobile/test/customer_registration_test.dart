import 'dart:convert';
import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoPicker, CupertinoSlidingSegmentedControl;
import 'package:file_selector_platform_interface/file_selector_platform_interface.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/transfers/presentation/transfer_customer_picker.dart';

class _FixtureGallery extends FileSelectorPlatform {
  @override
  Future<XFile?> openFile({
    List<XTypeGroup>? acceptedTypeGroups,
    String? initialDirectory,
    String? confirmButtonText,
  }) async => XFile.fromData(
    base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    ),
    name: 'synthetic.png',
  );
}

void main() {
  testWidgets(
    'transfer picker registers a customer with both ID images and reloads the review status',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(720, 1500));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final gallery = FileSelectorPlatform.instance;
      FileSelectorPlatform.instance = _FixtureGallery();
      addTearDown(() => FileSelectorPlatform.instance = gallery);
      var registrations = 0;
      var directoryLoads = 0;
      final api = NpayApi(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/customers')) {
            if (request.method == 'POST') {
              final body = jsonDecode(request.body);
              expect(body['consent'], isTrue);
              expect(body['profile']['nationality'], 'IN');
              expect(body['profile']['residence'], 'AE');
              expect(body['front'], isNotEmpty);
              expect(body['back'], isNotEmpty);
              registrations++;
              return http.Response('{"caseId":"fixture-case"}', 201);
            }
            directoryLoads++;
            return http.Response(
              jsonEncode({
                'items': [
                  if (registrations > 0) {'status': 'COMPLIANCE_REVIEW'},
                ],
              }),
              200,
            );
          }
          expect(
            request.url.path,
            endsWith('/mobile/workspace/customer-onboarding/config'),
          );
          return http.Response(
            '{"enabled":true,"phoneVerificationRequired":false}',
            200,
          );
        }),
      )..token = 'synthetic-widget-session';

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ListView(
              children: [
                TransferCustomerPicker(
                  AgentWorkspaceRepository(api),
                  (_, row) => Text(row['status']),
                  empty: 'No assigned customers.',
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tapText(String text) async {
        final target = find.text(text).last;
        await tester.ensureVisible(target);
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      await tester.enterText(find.byType(TextField), 'previous search');
      await tapText('Add customer');
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('previous search'), findsOneWidget);
      expect(directoryLoads, 1);
      await tapText('Add customer');
      await tapText(
        'The customer has given consent for Npay to collect and review these identity details and documents.',
      );
      await tapText('Continue');
      await tester.enterText(
        find.byKey(const ValueKey('kyc-phone')),
        '+971501234567',
      );
      await tapText('Continue');

      await tester.enterText(
        find.byKey(const ValueKey('kyc-name')),
        'Test Customer',
      );
      await tester.enterText(
        find.byKey(const ValueKey('kyc-emiratesId')),
        '784123456789012',
      );
      await tester.enterText(
        find.byKey(const ValueKey('kyc-nationality')),
        'India',
      );
      for (final key in ['dateOfBirth', 'issueDate', 'expiryDate']) {
        await tester.tap(find.byKey(ValueKey('kyc-$key')));
        await tester.pumpAndSettle();
        final years = tester
            .widget<CupertinoPicker>(find.byType(CupertinoPicker).last)
            .scrollController!;
        if (key != 'expiryDate') {
          years.jumpToItem(
            years.selectedItem - (key == 'dateOfBirth' ? 30 : 1),
          );
          await tester.pumpAndSettle();
        }
        await tapText('Done');
      }
      expect(
        tester
            .widget<FilledButton>(find.widgetWithText(FilledButton, 'Continue'))
            .onPressed,
        isNotNull,
      );
      await tapText('Continue');
      expect(find.text('Address & occupation'), findsOneWidget);

      await tapText('Continue');
      expect(
        find.text(
          'Use a 2-letter residence code (for example, AE for the UAE).',
        ),
        findsOneWidget,
      );
      await tester.enterText(
        find.byKey(const ValueKey('kyc-residence')),
        'United Arab Emirates',
      );
      await tester.enterText(
        find.byKey(const ValueKey('kyc-address')),
        'Synthetic test address',
      );
      await tester.enterText(
        find.byKey(const ValueKey('kyc-occupation')),
        'Synthetic test occupation',
      );
      await tapText('Continue');
      expect(find.text('Front of ID'), findsOneWidget);
      for (final side in ['Front of ID', 'Back of ID']) {
        expect(find.text(side), findsOneWidget);
        await tapText('Choose from gallery');
        expect(find.text('View full image'), findsOneWidget);
        await tapText('Continue');
      }
      expect(find.bySemanticsLabel('Emirates ID (front)'), findsOneWidget);
      final backSide = find.descendant(
        of: find.byType(CupertinoSlidingSegmentedControl<String>),
        matching: find.text('Back'),
      );
      await tester.ensureVisible(backSide);
      await tester.tap(backSide);
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel('Emirates ID (back)'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(Table),
          matching: find.text('Synthetic test occupation'),
        ),
        findsOneWidget,
      );
      await tapText('Submit for review');
      expect(find.text('Submitted for compliance review'), findsOneWidget);
      await tapText('Done');
      expect(find.text('COMPLIANCE_REVIEW'), findsOneWidget);
      expect(find.text('previous search'), findsNothing);
      expect(registrations, 1);
      expect(directoryLoads, 2);
      api.close();
    },
  );
}
