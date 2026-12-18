import 'dart:async';
import 'package:material_ui/material_ui.dart';
import '../../../shared/form_body.dart';
import '../../../shared/transfer_action_bar.dart';
import '../data/finxplor_repository.dart';
import 'transfer_quote_widgets.dart';
import 'delivery_logo.dart';

class DeliverySimulationPage extends StatefulWidget {
  const DeliverySimulationPage({
    super.key,
    required this.repo,
    required this.country,
    required this.initial,
    required this.customerLabel,
    required this.beneficiaryName,
    required this.purpose,
    this.onNewQuote,
  });
  final FinxplorRepository repo;
  final TransferCountry country;
  final SandboxDraft initial;
  final String customerLabel;
  final String beneficiaryName, purpose;
  final VoidCallback? onNewQuote;
  @override
  State<DeliverySimulationPage> createState() => _DeliverySimulationState();
}

class _DeliverySimulationState extends State<DeliverySimulationPage> {
  late SandboxDraft draft = widget.initial;
  late final DateTime expires = DateTime.parse(
    draft.simulation!['expiresAt'],
  ).toLocal();
  Timer? timer;
  bool busy = false;
  String? problem;
  @override
  void initState() {
    super.initState();
    timer = Timer(expires.difference(DateTime.now()), () {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  Future<void> advance(String next) async {
    if (busy) return;
    setState(() {
      busy = true;
      problem = null;
    });
    try {
      final response = await widget.repo.simulationStep(draft.id, next);
      if (mounted) setState(() => draft = response);
    } catch (e) {
      if (mounted) {
        setState(
          () => problem = e is StateError
              ? e.message
              : 'Could not update this quote. Retry to check the recorded step.',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final simulation = draft.simulation!;
    final stage = simulation['stage'];
    final complete = stage == 'SIMULATION_COMPLETE';
    final step = stage == 'QUOTED'
        ? 3
        : stage == 'CONSENT_SIMULATED'
        ? 4
        : 5;
    final expired = !expires.isAfter(DateTime.now());
    final declined = draft.review == 'DECLINED';
    final blocked = expired || declined;
    final title = complete
        ? 'Simulation complete'
        : switch (step) {
            3 => 'Review & consent',
            4 => 'Payment evidence',
            _ => 'Confirm transfer',
          };
    final button = complete
        ? 'Done'
        : blocked
        ? (widget.onNewQuote == null
              ? 'Back to history'
              : 'Request a new quote')
        : switch (step) {
            3 => 'Simulate consent',
            4 => 'Simulate payment',
            _ => 'Confirm synthetic transfer',
          };
    final total = displayMoney(simulation['total']);
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: FormBody(
        children: [
          Text(
            deliveryRouteLabel(widget.country, draft.method, draft.institution),
          ),
          const SizedBox(height: 10),
          TransferProgress(step: step),
          if (step == 3) ...[
            TransferConsentReceipt(
              recipientName: widget.beneficiaryName,
              delivery: deliveryName(draft.method, draft.institution),
              sender: widget.customerLabel,
              received: draft.receive,
              sent: draft.source,
              fee: displayMoney(simulation['fee']),
              debit: total,
              rate:
                  '1 ${draft.sourceCurrency} = ${draft.rate} ${draft.currency}',
              current: !blocked,
            ),
            TransferFact('Transfer purpose', widget.purpose),
          ] else if (step == 4)
            TransferPaymentSummary(
              amount: total,
              recorded: simulation['evidenceAt'] != null,
              simulated: true,
              current: !blocked,
            )
          else
            TransferConfirmationSummary(
              received: draft.receive,
              recipient: widget.beneficiaryName,
              debit: total,
            ),
          if (complete) SelectableText('Reference ${draft.id}'),
          if (!complete && blocked)
            Text(
              declined
                  ? 'The administrator declined this request.'
                  : 'This quote has expired. Start a new quote to continue.',
            ),
          if (problem != null)
            Text(
              problem!,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
        ],
      ),
      bottomNavigationBar: TransferActionBar(
        child: FilledButton(
          onPressed: busy
              ? null
              : () {
                  if (complete || (blocked && widget.onNewQuote == null)) {
                    Navigator.pop(context);
                    return;
                  }
                  if (blocked) {
                    widget.onNewQuote!();
                    return;
                  }
                  advance(switch (step) {
                    3 => 'CONSENT_SIMULATED',
                    4 => 'PAYMENT_SIMULATED',
                    _ => 'SIMULATION_COMPLETE',
                  });
                },
          child: Text(button),
        ),
      ),
    );
  }
}
