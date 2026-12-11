import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/agent_workspace/data/agent_workspace_repository.dart';
import 'package:npay_agent/features/agent_workspace/presentation/customer_registration.dart';

void main() {
  testWidgets(
    'valid Emirates ID details advance and address is validated on its own step',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(720, 1500));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final dates = [
        DateTime(1991, 4, 7),
        DateTime(2020, 2, 18),
        DateTime(2030, 2, 17),
      ];
      var dateIndex = 0;
      final api = NpayApi(
        client: MockClient((request) async {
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
          home: CustomerRegistration(
            AgentWorkspaceRepository(api),
            datePicker: (_, __, ___, ____) async => dates[dateIndex++],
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
      }
      expect(dateIndex, 3);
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
      api.close();
    },
  );
}
