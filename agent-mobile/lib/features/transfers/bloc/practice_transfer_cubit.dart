import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/api.dart';

// These fixed prices exist only inside the on-device practice wallet.
enum PracticeRoute {
  bangladesh('Bangladesh', 'USD', 'BDT', 100, ['Cash pickup (COTC)']),
  pakistan('Pakistan', 'USD', 'PKR', 200, ['Bank account']),
  india('India', 'USD', 'INR', 80, ['Bank account', 'UPI']),
  bkash('Bangladesh', 'AED', 'BDT', 32, ['bKash']),
  philippines('Philippines', 'AED', 'PHP', 15, ['GCash']);

  const PracticeRoute(
    this.country,
    this.source,
    this.destination,
    this.rate,
    this.methods,
  );
  final String country, source, destination;
  final int rate;
  final List<String> methods;
}

String practiceMoney(String currency, BigInt minor) {
  final hundred = BigInt.from(100);
  return '$currency ${minor ~/ hundred}.${(minor % hundred).toString().padLeft(2, '0')}';
}

enum PracticeRecipient { a, b }

class PracticeQuote {
  PracticeQuote(this.route, this.method, this.principal, this.beneficiary);
  final PracticeRecipient beneficiary;
  final PracticeRoute route;
  final String method;
  final BigInt principal;
  BigInt get fee => BigInt.from(25);
  BigInt get debit => principal + fee;
  BigInt get receive => principal * BigInt.from(route.rate);
  String get recipient =>
      '${route.country} test recipient ${beneficiary.name.toUpperCase()}';
}

class PracticeReceipt {
  PracticeReceipt(this.reference, this.quote, this.remaining);
  final String reference;
  final PracticeQuote quote;
  final BigInt remaining;
}

// Owned by the signed-in agent's TransferCubit. No API, account or provider funds.
class PracticeWallet {
  final _balances = {'USD': BigInt.from(10000), 'AED': BigInt.from(10000)};
  final _receipts = <PracticeRoute, PracticeReceipt>{};
  int _sequence = 0;
  BigInt available(PracticeRoute route) => _balances[route.source]!;
  PracticeReceipt? last(PracticeRoute route) => _receipts[route];
  PracticeReceipt _post(PracticeQuote quote) {
    final route = quote.route, remaining = available(route) - quote.debit;
    if (remaining.isNegative) throw StateError('Insufficient practice funds.');
    final receipt = PracticeReceipt(
      'DEMO-${route.destination}-${++_sequence}',
      quote,
      remaining,
    );
    _balances[route.source] = remaining;
    _receipts[route] = receipt;
    return receipt;
  }
}

sealed class PracticeState {}

class PracticeEntry extends PracticeState {
  PracticeEntry([this.error]);
  final String? error;
}

class PracticeReview extends PracticeState {
  PracticeReview(
    this.quote,
    this.expiresAt, {
    this.consent = false,
    this.payment = false,
  });
  final PracticeQuote quote;
  final DateTime expiresAt;
  final bool consent, payment;
}

class PracticeComplete extends PracticeState {
  PracticeComplete(this.receipt);
  final PracticeReceipt receipt;
}

class PracticeTransferCubit extends Cubit<PracticeState> {
  PracticeTransferCubit(this.route, this.wallet, {DateTime Function()? now})
    : now = now ?? DateTime.now,
      super(PracticeEntry());
  final DateTime Function() now;
  bool get walletDelivery =>
      route == PracticeRoute.bkash || route == PracticeRoute.philippines;
  final PracticeRoute route;
  final PracticeWallet wallet;
  void review(String method, String amount, PracticeRecipient beneficiary) {
    if (state is! PracticeEntry || !route.methods.contains(method)) return;
    final minor = twoDecimalMinorUnits(amount);
    if (minor == null) {
      emit(
        PracticeEntry('Enter a positive amount with up to two decimal places.'),
      );
      return;
    }
    final quote = PracticeQuote(
      route,
      method,
      BigInt.parse(minor),
      beneficiary,
    );
    if (quote.debit > wallet.available(route)) {
      emit(PracticeEntry('The amount and fee exceed your practice balance.'));
      return;
    }
    emit(PracticeReview(quote, now().add(const Duration(minutes: 2))));
  }

  void edit() {
    if (state is PracticeReview) emit(PracticeEntry());
  }

  void evidence({bool? consent, bool? payment}) {
    if (state case final PracticeReview review) {
      emit(
        PracticeReview(
          review.quote,
          review.expiresAt,
          consent: consent ?? review.consent,
          payment: payment ?? review.payment,
        ),
      );
    }
  }

  void confirm() {
    if (state case final PracticeReview review) {
      if (!now().isBefore(review.expiresAt)) {
        emit(
          PracticeEntry('This practice quote expired. Review a fresh quote.'),
        );
        return;
      }
      if (walletDelivery && !(review.consent && review.payment)) return;
      final quote = review.quote;
      try {
        emit(PracticeComplete(wallet._post(quote)));
      } on StateError catch (e) {
        emit(PracticeEntry(e.message));
      }
    }
  }
}
