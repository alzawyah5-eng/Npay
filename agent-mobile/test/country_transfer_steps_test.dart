import 'dart:convert';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/core/api.dart';
import 'package:npay_agent/features/accounts/data/account_repository.dart';
import 'package:npay_agent/features/transfers/bloc/practice_transfer_cubit.dart';
import 'package:npay_agent/features/transfers/bloc/transfer_cubit.dart';
import 'package:npay_agent/features/transfers/presentation/country_page.dart';

void main() {
  for (final route in PracticeRoute.values) {
    for (final method in route.methods) {
      testWidgets(
        '${route.country} $method selects the provider method and registered customer',
        (tester) async {
          final cubit = TransferCubit();
          if (route == PracticeRoute.philippines) {
            tester.view.devicePixelRatio = 1;
            tester.view.physicalSize = const Size(320, 700);
            addTearDown(tester.view.resetDevicePixelRatio);
            addTearDown(tester.view.resetPhysicalSize);
          }
          addTearDown(cubit.close);
          final calls = <String>[];
          final sbi = route == PracticeRoute.india && method == 'Bank account';
          final providerMethod = method == 'Bank account'
              ? 'BankAccount'
              : method == 'UPI'
              ? 'UPI'
              : 'COTC';
          final api = NpayApi(
            client: MockClient((req) async {
              calls.add(req.url.path);
              final Object reply;
              if (req.url.path.endsWith('/routes')) {
                reply = {
                  'options': [],
                  'estimateOptions': [
                    {
                      'currency': route.destination,
                      'optionId': 'fixture',
                      'deliveryMethod': providerMethod,
                      'label': sbi
                          ? 'STATE BANK OF INDIA'
                          : 'Fixture institution',
                      'branch': '',
                    },
                    if (sbi) ...[
                      {
                        'currency': 'INR',
                        'deliveryMethod': 'BankAccount',
                        'label': 'STATE BANK OF INDIA',
                        'branch': 'Mumbai',
                        'optionId': 'sbi-mumbai',
                      },
                      {
                        'currency': 'INR',
                        'deliveryMethod': 'UPI',
                        'label': 'UPI Transactions India',
                        'branch': '',
                        'optionId': 'upi',
                      },
                    ],
                  ],
                };
              } else if (req.url.path.endsWith('/recipients')) {
                expect(req.url.queryParameters['optionId'], 'fixture');
                reply = {'items': []};
              } else if (req.url.path.endsWith('/customers')) {
                reply = {
                  'items': [
                    {
                      'id': 'customer-1',
                      'uinSuffix': '12345678',
                      'status': 'APPROVED',
                      'hasConsent': true,
                      'phoneVerified': true,
                    },
                  ],
                  'next': null,
                };
              } else if (req.url.path.endsWith('/pricing')) {
                reply = {
                  'rates': [
                    if (req.url.queryParameters['baseCurrency'] == 'AED')
                      {
                        'id': 'fixture-aed',
                        'baseCurrency': 'AED',
                        'currency': route.destination,
                        'source': 'MANUAL',
                        'rate': '32.10',
                        'expiresAt': DateTime.now()
                            .toUtc()
                            .add(const Duration(hours: 1))
                            .toIso8601String(),
                      },
                  ],
                };
              } else if (req.url.path.endsWith('/estimates')) {
                expect(jsonDecode(req.body), {
                  'currency': route.destination,
                  'optionId': 'fixture',
                  'amountMinor': '100',
                  'agentRateId': 'fixture-aed',
                  'sourceCurrency': 'AED',
                });
                reply = {
                  'source': {'currency': 'AED', 'amountMinor': '100'},
                  'fee': {'currency': 'AED', 'amountMinor': '500'},
                  'totalDebit': {'currency': 'AED', 'amountMinor': '600'},
                  'receive': {
                    'currency': route.destination,
                    'amountMinor': '3210',
                  },
                  'exchangeRate': '32.10',
                };
              } else if (req.url.path.endsWith('/simulation-quotes')) {
                final input = jsonDecode(req.body);
                expect(input['recipient']['receiveMinor'], '3210');
                reply = {
                  'id': 'fixture-quote',
                  'source': {'currency': 'AED', 'amountMinor': '100'},
                  'receive': {
                    'currency': route.destination,
                    'amountMinor': '3210',
                  },
                  'institution': 'Fixture institution',
                  'deliveryMethod': providerMethod,
                  'exchangeRate': '32.10',
                  'observedAt': DateTime.now().toUtc().toIso8601String(),
                  'simulation': {
                    'stage': 'QUOTED',
                    'expiresAt': DateTime.now()
                        .toUtc()
                        .add(const Duration(minutes: 5))
                        .toIso8601String(),
                    'fee': {'currency': 'AED', 'amountMinor': '500'},
                    'total': {'currency': 'AED', 'amountMinor': '600'},
                  },
                };
              } else {
                fail('Unexpected request ${req.url.path}');
              }
              return http.Response(jsonEncode(reply), 200);
            }),
          );
          addTearDown(api.close);
          await tester.pumpWidget(
            RepositoryProvider.value(
              value: AccountRepository(api),
              child: MaterialApp(
                home: BlocProvider.value(
                  value: cubit,
                  child: const CountryPage(),
                ),
              ),
            ),
          );
          Future<void> tap(String label) async {
            if (find.text(label).evaluate().isEmpty) {
              await tester.scrollUntilVisible(
                find.text(label),
                200,
                scrollable: find.byType(Scrollable).first,
              );
            }
            final target = find.text(label).last;
            await tester.ensureVisible(target);
            await tester.pumpAndSettle();
            await tester.tap(target);
            await tester.pumpAndSettle();
          }

          await tap(route.country);
          if (sbi) {
            final bank = find.widgetWithText(Card, 'SBI Bank');
            final upi = find.widgetWithText(Card, 'UPI');
            expect(bank, findsOneWidget);
            expect(upi, findsOneWidget);
            expect(tester.getRect(upi).top - tester.getRect(bank).bottom, 16);
          }
          expect(find.textContaining('Indicative rate'), findsNothing);
          expect(find.text('Estimate in AED'), findsNothing);
          expect(calls.any((path) => path.endsWith('/pricing')), isFalse);
          final wallet =
              route == PracticeRoute.philippines ||
              route == PracticeRoute.bkash;
          if (route == PracticeRoute.philippines) {
            final tile = find.widgetWithText(ListTile, 'GCash');
            expect(tester.getSize(tile).height, lessThanOrEqualTo(80));
          }
          final provider = route == PracticeRoute.philippines
              ? 'GCash'
              : wallet
              ? 'bKash'
              : sbi
              ? 'SBI Bank'
              : providerMethod == 'UPI'
              ? 'UPI'
              : 'Fixture institution';
          await tap(provider);
          expect(find.text('Select customer'), findsOneWidget);
          expect(find.text('Add customer'), findsOneWidget);
          expect(
            tester.getTopLeft(find.text('Add customer')).dy,
            greaterThan(tester.getBottomLeft(find.byType(TextField).first).dy),
          );
          if (!wallet) {
            await tap('UIN ending 12345678');
            await tap('Beneficiaries');
            await tap('Add beneficiary');
            final inputs = find.byType(TextFormField);
            await tester.enterText(inputs.at(0), 'Test Recipient');
            await tester.enterText(
              inputs.at(1),
              providerMethod == 'UPI' ? 'demo@upi' : '1234567890',
            );
            await tap('Continue to amount');
            expect(find.text('Test Recipient'), findsNothing);
            expect(find.byTooltip('Change beneficiary'), findsNothing);
            expect(find.text('Simulation · No funds will move.'), findsNothing);
            await tester.enterText(find.byType(TextField).first, '1.00');
            await tester.enterText(
              find.widgetWithText(TextField, 'Transfer purpose'),
              'Family support',
            );
            await tap('Get estimate');
            expect(find.text('Review & consent'), findsOneWidget);
            expect(find.text('${route.destination} 32.10'), findsOneWidget);
            expect(find.text('1 AED = 32.10 ${route.destination}'), findsOneWidget);
            expect(find.text('Get estimate and save draft'), findsNothing);
          }
          expect(find.text('Practice a transfer'), findsNothing);
          expect(calls.any((p) => p.endsWith('/drafts')), isFalse);
        },
      );
    }
  }
  test('wallet practice requires both evidence and a current quote', () async {
    final wallet = PracticeWallet();
    var time = DateTime.utc(2026);
    final cubit = PracticeTransferCubit(
      PracticeRoute.bkash,
      wallet,
      now: () => time,
    );
    cubit.review('bKash', '1.00', PracticeRecipient.a);
    cubit.confirm();
    expect(wallet.last(PracticeRoute.bkash), isNull);
    cubit.evidence(consent: true, payment: true);
    time = time.add(const Duration(minutes: 2));
    cubit.confirm();
    expect(wallet.last(PracticeRoute.bkash), isNull);
    expect((cubit.state as PracticeEntry).error, contains('expired'));
    await cubit.close();
  });
  test(
    'confirmation can debit once and practice wallets belong to a single agent session',
    () async {
      final wallet = PracticeWallet(), route = PracticeRoute.india;
      final cubit = PracticeTransferCubit(route, wallet);
      cubit.review('UPI', '0.01', PracticeRecipient.b);
      cubit.confirm();
      cubit.confirm();
      expect(wallet.last(route)!.quote.receive, BigInt.from(80));
      expect(wallet.available(route), BigInt.from(9974));
      expect(PracticeWallet().last(route), isNull);
      await cubit.close();
    },
  );
}
