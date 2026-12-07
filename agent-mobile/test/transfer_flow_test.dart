import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:npay_agent/features/transfers/bloc/transfer_cubit.dart';
import 'package:npay_agent/features/transfers/presentation/country_page.dart';

void main() {
  testWidgets('bKash input validation, back navigation, review and status', (
    tester,
  ) async {
    final cubit = TransferCubit()..choose(WalletRoute.bangladesh);
    addTearDown(cubit.close);
    await tester.pumpWidget(
      BlocProvider.value(
        value: cubit,
        child: const MaterialApp(home: CountryPage()),
      ),
    );
    Future<void> press(String label) async {
      final button = find.text(label);
      if (button.evaluate().isEmpty) {
        await tester.scrollUntilVisible(
          button,
          180,
          scrollable: find.byType(Scrollable).first,
        );
      }
      await Scrollable.ensureVisible(tester.element(button), alignment: 0.5);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    Future<void> enter(int index, String value) async {
      final field = find.byType(TextFormField).at(index);
      await tester.ensureVisible(field);
      await tester.enterText(field, value);
    }

    await press('Continue');
    expect(find.text('This field is required.'), findsWidgets);
    await enter(0, 'Test Sender');
    await enter(1, 'UIN-001');
    await press('Continue');
    expect(find.text('bKash wallet number'), findsOneWidget);
    await enter(0, 'Test Beneficiary');
    await enter(1, '+639123456789');
    await press('Continue');
    expect(find.text('Enter a valid bKash mobile number.'), findsOneWidget);
    await enter(1, '01712 345678');
    await press('Continue');
    await enter(0, '12.345');
    await press('Review details');
    expect(
      find.text('Enter a positive AED amount with up to two decimal places.'),
      findsOneWidget,
    );
    await enter(0, '12.50');
    await enter(1, 'TEST-REF');
    await press('Review details');
    expect(find.text('AED 12.50'), findsOneWidget);
    expect(find.textContaining('+8801712345678'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Quote unavailable'),
      150,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Quote unavailable'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Transfer amount'), findsOneWidget);
    expect(find.text('12.50'), findsOneWidget);
    await enter(0, '15');
    await press('Review details');
    expect(find.text('AED 15.00'), findsOneWidget);
    await press('Keep draft');
    expect(find.textContaining('ending 5678'), findsOneWidget);
    expect(find.textContaining('+8801712345678'), findsNothing);
    await press('Review draft');
    expect(find.text('Review transfer'), findsOneWidget);
  });

  test(
    'switching countries clears the previous recipient and payment reference',
    () {
      final cubit = TransferCubit();
      addTearDown(cubit.close);
      cubit.choose(WalletRoute.philippines);
      cubit.sender(name: 'Sender', id: 'UIN-10');
      cubit.next();
      cubit.recipient(name: 'Recipient', wallet: '09123456789');
      cubit.next();
      cubit.amount(value: '15', paymentRef: 'TEST');
      cubit.back();
      cubit.back();
      cubit.back();
      cubit.choose(WalletRoute.bangladesh);
      expect(cubit.state.sender, 'Sender');
      expect(cubit.state.wallet, isEmpty);
      expect(cubit.state.recipient, isEmpty);
      expect(cubit.state.paymentRef, isEmpty);
      expect(cubit.state.route, WalletRoute.bangladesh);
    },
  );
}
