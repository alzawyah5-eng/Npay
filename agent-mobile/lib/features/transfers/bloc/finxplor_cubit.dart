import 'package:flutter_bloc/flutter_bloc.dart';
import 'dart:convert';
import '../data/finxplor_repository.dart';

class FinxplorState {
  const FinxplorState({
    this.loading = false,
    this.options = const [],
    this.draft,
    this.estimate,
    this.error,
  });
  final bool loading;
  final List<TransferOption> options;
  final SandboxDraft? draft;
  final TransferEstimate? estimate;
  final String? error;
}

class FinxplorCubit extends Cubit<FinxplorState> {
  FinxplorCubit(this.repo, this.country) : super(const FinxplorState());
  final FinxplorRepository repo;
  final TransferCountry country;
  Map<String, dynamic>? estimateInput;
  String? previous;
  String? requestKey;
  String message(Object error) => error is StateError
      ? error.message.toString()
      : 'Could not reach Npay. Try again.';
  void update(FinxplorState value) {
    if (!isClosed) emit(value);
  }

  Future<void> load() async {
    if (state.loading) return;
    update(const FinxplorState(loading: true));
    try {
      update(FinxplorState(options: await repo.options(country)));
    } catch (e) {
      update(FinxplorState(error: message(e)));
    }
  }

  void newQuote() {
    previous = null;
    requestKey = null;
    estimateInput = null;
    update(FinxplorState(options: state.options));
  }

  void editEstimate() {
    if (state.estimate != null) update(FinxplorState(options: state.options));
  }

  Future<void> prepareQuote(
    String optionId,
    String amountMinor, {
    String? agentRateId,
    required String customerId,
    required String name,
    required String reference,
    required String purpose,
    String? savedRecipient,
  }) async {
    if (state.loading) return;
    final options = state.options;
    final matches = options.where((o) => o.id == optionId);
    if (matches.length != 1) return;
    final body = <String, dynamic>{
      'currency': country.currency,
      'optionId': optionId,
      'sourceCurrency': 'AED',
      'amountMinor': amountMinor,
      'agentRateId': agentRateId,
    };
    update(FinxplorState(options: options, loading: true));
    try {
      final estimate = await repo.estimate(body);
      if (isClosed) return;
      estimateInput = {...body, 'customerId': customerId};
      update(FinxplorState(options: options, estimate: estimate));
      await requestReview(
        name,
        reference,
        purpose,
        savedRecipient: savedRecipient,
      );
    } catch (e) {
      update(FinxplorState(options: options, error: message(e)));
    }
  }

  Future<void> requestReview(
    String name,
    String reference,
    String purpose, {
    String? savedRecipient,
  }) async {
    final estimate = state.estimate,
        input = estimateInput,
        options = state.options;
    if (state.loading || estimate == null || input == null) return;
    final option = options.singleWhere((o) => o.id == input['optionId']);
    final body = {
      ...input,
      'recipient': {
        if (savedRecipient == null) ...{
          'legalName': name.trim(),
          'reference': reference.trim(),
        } else
          'savedRecipient': savedRecipient,
        'purpose': purpose.trim(),
        'deliveryMethod': option.method,
        'receiveMinor': estimate.receiveMinor,
      },
    };
    final signature = jsonEncode(body);
    if (signature != previous) {
      previous = signature;
      requestKey = repo.api.key();
    }
    update(FinxplorState(options: options, estimate: estimate, loading: true));
    try {
      update(
        FinxplorState(
          options: options,
          draft: await repo.requestReview(body, requestKey!),
        ),
      );
    } catch (e) {
      update(
        FinxplorState(options: options, estimate: estimate, error: message(e)),
      );
    }
  }
}
