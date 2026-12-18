import 'dart:async';
import 'package:material_ui/material_ui.dart';
import '../../../shared/form_body.dart';
import '../../../shared/transfer_action_bar.dart';
import '../data/finxplor_repository.dart';
import 'transfer_quote_widgets.dart';

class DeliverySimulationPage extends StatefulWidget {
  const DeliverySimulationPage({
    super.key,
    required this.repo,
    required this.initial,
    required this.customerLabel,
    required this.beneficiaryName,
    required this.purpose,
    this.onNewQuote,
  });
  final FinxplorRepository repo;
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
          TransferProgress(step: step),
          Text(
            [
              draft.institution,
              if (draft.branch.isNotEmpty) draft.branch,
            ].join(' · '),
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const Text('Simulation · No funds will move.'),
          if (step == 3) ...[
            TransferFact('Sender', widget.customerLabel),
            TransferFact('Beneficiary', widget.beneficiaryName),
            TransferFact('Transfer purpose', widget.purpose),
            TransferFact('Delivery method', draft.method),
            TransferFact('Send amount', draft.source),
            TransferAmountSummary(
              standalone: true,
              currency: draft.currency,
              received: draft.receive,
              rate:
                  '1 ${draft.sourceCurrency} = ${draft.rate} ${draft.currency}',
              fee: displayMoney(simulation['fee']),
              debit: total,
            ),
            const Text('Simulate customer consent for these quoted terms.'),
          ] else ...[
            TransferFact(
              'Customer consent',
              simulation['consentAt'] == null ? 'Pending' : 'Simulated',
            ),
            TransferFact('Service fee', displayMoney(simulation['fee'])),
            TransferFact('Total payable', total),
            TransferFact(
              'Payment evidence',
              simulation['evidenceAt'] == null
                  ? 'Awaiting simulation'
                  : 'Simulated',
            ),
            if (step == 5) TransferFact('Recipient gets', draft.receive),
            if (step == 4)
              const Text('Record simulated payment evidence for this quote.'),
            if (step == 5)
              Text(
                complete
                    ? 'The administrator can view the completed simulation.'
                    : 'Confirm to record this simulation for the administrator.',
              ),
          ],
          SelectableText('Quote reference ${draft.id}'),
          if (!complete)
            TransferFact(
              'Quote expires',
              MaterialLocalizations.of(
                context,
              ).formatTimeOfDay(TimeOfDay.fromDateTime(expires)),
            ),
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
