import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter/foundation.dart';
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
  Map<String, dynamic>? previous;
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

  void editEstimate() {
    if (state.estimate != null) update(FinxplorState(options: state.options));
  }

  Future<void> price(
    String optionId,
    String amountMinor,
    String sender,
    String recipient, {
    String? agentRateId,
  }) async {
    if (state.loading) return;
    final options = state.options;
    final matches = options.where((o) => o.id == optionId);
    if (matches.length != 1) return;
    final body = <String, dynamic>{
      'currency': country.currency,
      'optionId': optionId,
      'amountMinor': amountMinor,
      'agentRateId': agentRateId,
    };
    if (matches.single.estimateOnly) {
      update(FinxplorState(options: options, loading: true));
      try {
        final estimate = await repo.estimate(body);
        update(FinxplorState(options: options, estimate: estimate));
      } catch (e) {
        update(FinxplorState(options: options, error: message(e)));
      }
      return;
    }
    if (sender.isNotEmpty) body['senderFixture'] = sender;
    if (recipient.isNotEmpty) body['recipientFixture'] = recipient;
    if (!mapEquals(body, previous)) {
      previous = body;
      requestKey = repo.api.key();
    }
    update(FinxplorState(options: options, loading: true));
    try {
      update(
        FinxplorState(
          options: options,
          draft: await repo.create(body, requestKey!),
        ),
      );
    } catch (e) {
      update(FinxplorState(options: options, error: message(e)));
    }
  }
}
