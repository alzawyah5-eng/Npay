import '../../../shared/npay_icon.dart';
import 'transfer_quote_widgets.dart';
import 'delivery_simulation_page.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart'
    show RecordPanel, titleCase;
import 'dart:async';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../core/api.dart';
import '../../../shared/form_body.dart';
import '../bloc/finxplor_cubit.dart';
import '../bloc/agent_rate_cubit.dart';
import '../data/finxplor_repository.dart';
import 'delivery_beneficiaries.dart';
import 'transfer_customer_picker.dart';

class FinxplorPage extends StatefulWidget {
  const FinxplorPage({
    super.key,
    this.initialOptionId,
    this.initialCustomer,
    this.initialBeneficiary,
  });
  final String? initialOptionId;
  final WorkspaceRow? initialCustomer;
  final DeliveryBeneficiary? initialBeneficiary;
  @override
  State<FinxplorPage> createState() => _FinxplorPageState();
}

class _FinxplorPageState extends State<FinxplorPage> {
  final amount = TextEditingController();
  final purpose = TextEditingController();
  String? problem;
  DeliveryBeneficiary? beneficiary;
  String? get selected => beneficiary?.option.id ?? widget.initialOptionId;
  WorkspaceRow? customer;
  late final AgentRateCubit rates;
  @override
  void initState() {
    super.initState();
    customer = widget.initialCustomer;
    beneficiary = widget.initialBeneficiary;
    final cubit = context.read<FinxplorCubit>();
    rates = AgentRateCubit(
      cubit.repo,
      cubit.country.currency,
      baseCurrency: "AED",
    );
  }

  @override
  void dispose() {
    rates.close();
    amount.dispose();
    purpose.dispose();
    super.dispose();
  }

  void quote(FinxplorCubit cubit) {
    final minor = twoDecimalMinorUnits(amount.text);
    setState(
      () => problem = selected == null
          ? 'Choose a delivery option.'
          : minor == null
          ? 'Enter a positive AED amount with up to two decimal places.'
          : purpose.text.trim().isEmpty
          ? 'Enter the transfer purpose.'
          : null,
    );
    if (problem != null) return;
    final current = rates.state;
    if (current.ready && current.rate == null) {
      setState(
        () => problem =
            'A current published AED rate is required for this destination.',
      );
      rates.refresh();
      return;
    }
    if (!current.ready ||
        (current.rate != null &&
            !current.rate!.expiresAt.isAfter(DateTime.now()))) {
      setState(
        () =>
            problem = 'Refresh the agent rate and review it before continuing.',
      );
      rates.refresh();
      return;
    }
    FocusScope.of(context).unfocus();
    cubit.prepareQuote(
      selected!,
      minor!,
      agentRateId: current.rate?.id,
      customerId: customer!['id'] as String,
      name: beneficiary!.name,
      reference: beneficiary!.reference,
      purpose: purpose.text,
      savedRecipient: beneficiary!.savedId,
    );
  }

  Future<void> chooseBeneficiary(FinxplorCubit cubit) async {
    final owner = customer!['id'] as String;
    final picked = await Navigator.push<DeliveryBeneficiary>(
      context,
      MaterialPageRoute(
        builder: (_) => BlocProvider.value(
          value: cubit,
          child: DeliveryBeneficiaries(
            customerId: owner,
            initialOptionId: widget.initialOptionId,
            selectedOptionId: selected,
          ),
        ),
      ),
    );
    if (!mounted || picked == null || customer?['id'] != owner) return;
    setState(() {
      beneficiary = picked;
      purpose.clear();
      problem = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<FinxplorCubit>();
    if (customer == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Select customer')),
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            TransferCustomerPicker(AgentWorkspaceRepository(cubit.repo.api), (
              c,
              row,
            ) {
              final eligible =
                  row['status'] == 'APPROVED' &&
                  row['hasConsent'] == true &&
                  (row['phoneVerified'] == true ||
                      row['transferPhoneVerificationRequired'] == false);
              return RecordPanel(
                art: NpayArt.customer,
                title: customerLabel(row),
                subtitle: row['status'] == 'APPROVED' && !eligible
                    ? 'Transfer requirements pending'
                    : titleCase(row['status'] ?? 'Pending'),
                action: eligible ? () => setState(() => customer = row) : null,
              );
            }, empty: 'No customers available.'),
          ],
        ),
      );
    }
    if (beneficiary == null) {
      return PopScope(
        canPop: false,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) {
            setState(() {
              customer = null;
              amount.clear();
              problem = null;
            });
          }
        },
        child: Scaffold(
          appBar: AppBar(title: const Text('Customer')),
          body: FormBody(
            children: [
              Text(customerLabel(customer!)),
              RecordPanel(
                art: NpayArt.report,
                title: 'Transaction history',
                subtitle:
                    'View transfer requests for this customer and destination.',
                action: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => DraftHistory(
                      cubit.repo,
                      cubit.country,
                      customer!['id'] as String,
                    ),
                  ),
                ),
              ),
              RecordPanel(
                art: NpayArt.beneficiary,
                title: 'Beneficiaries',
                subtitle: 'Choose a saved beneficiary or add a new one.',
                action: () => chooseBeneficiary(cubit),
              ),
            ],
          ),
        ),
      );
    }
    return BlocBuilder<FinxplorCubit, FinxplorState>(
      builder: (context, state) => PopScope(
        canPop:
            state.draft != null ||
            (widget.initialCustomer != null &&
                state.estimate == null &&
                !state.loading),
        onPopInvokedWithResult: (popped, _) {
          if (popped || state.loading || state.draft != null) return;
          if (state.estimate != null) {
            cubit.editEstimate();
          } else {
            setState(() => beneficiary = null);
          }
        },
        child: state.draft != null
            ? DeliverySimulationPage(
                repo: cubit.repo,
                initial: state.draft!,
                customerLabel: customerLabel(customer!),
                beneficiaryName:
                    '${beneficiary!.name} · ${beneficiary!.maskedReference}',
                purpose: purpose.text,
                onNewQuote: cubit.newQuote,
              )
            : Scaffold(
                appBar: AppBar(title: const Text('Amount & quote')),
                body: Builder(
                  builder: (context) {
                    final chosen = state.options
                        .where((o) => o.id == selected)
                        .firstOrNull;
                    final estimate = state.estimate;
                    return FormBody(
                      children: [
                        if (chosen != null) ...[
                          TransferProgress(step: 2),
                          Text('Simulation · No funds will move.'),
                          ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(beneficiary!.name),
                            subtitle: Text(chosen.label),
                            trailing: IconButton(
                              tooltip: 'Change beneficiary',
                              icon: const Icon(Icons.edit_outlined),
                              onPressed: state.loading
                                  ? null
                                  : () async {
                                      cubit.editEstimate();
                                      await chooseBeneficiary(cubit);
                                    },
                            ),
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              TransferSendCard(
                                controller: amount,
                                onChanged: (_) => setState(() {}),
                                enabled: !state.loading && estimate == null,
                              ),
                              BlocBuilder<AgentRateCubit, AgentRateState>(
                                bloc: rates,
                                builder: (context, pricing) {
                                  final published = pricing.rate;
                                  final minor = twoDecimalMinorUnits(
                                    amount.text,
                                  );
                                  final preview =
                                      published != null &&
                                          published.expiresAt.isAfter(
                                            DateTime.now(),
                                          ) &&
                                          minor != null
                                      ? displayMoney({
                                          'currency': cubit.country.currency,
                                          'amountMinor': published
                                              .estimateMinor(
                                                BigInt.parse(minor),
                                              )
                                              .toString(),
                                        })
                                      : '—';
                                  return TransferAmountSummary(
                                    currency: cubit.country.currency,
                                    received: estimate?.receive ?? preview,
                                    rate: estimate != null
                                        ? '1 AED = ${estimate.rate} ${cubit.country.currency}'
                                        : published == null
                                        ? 'No current published AED rate'
                                        : '1 AED = ${published.rate} ${cubit.country.currency}',
                                    fee:
                                        estimate?.fee ??
                                        displayMoney({
                                          'currency': 'AED',
                                          'amountMinor':
                                              simulatedAedServiceFeeMinor
                                                  .toString(),
                                        }),
                                    debit:
                                        estimate?.total ??
                                        (minor == null
                                            ? '—'
                                            : displayMoney({
                                                'currency': 'AED',
                                                'amountMinor':
                                                    (BigInt.parse(minor) +
                                                            BigInt.from(
                                                              simulatedAedServiceFeeMinor,
                                                            ))
                                                        .toString(),
                                              })),
                                    estimate: true,
                                  );
                                },
                              ),
                              const SizedBox(height: 14),
                              TextField(
                                controller: purpose,
                                enabled: !state.loading && estimate == null,
                                maxLength: 120,
                                decoration: const InputDecoration(
                                  labelText: 'Transfer purpose',
                                ),
                              ),
                            ],
                          ),
                          if (problem != null || state.error != null)
                            Text(problem ?? state.error!),
                          FilledButton(
                            onPressed: state.loading
                                ? null
                                : estimate == null
                                ? () => quote(cubit)
                                : () => cubit.requestReview(
                                    beneficiary!.name,
                                    beneficiary!.reference,
                                    purpose.text,
                                    savedRecipient: beneficiary!.savedId,
                                  ),
                            child: Text(
                              estimate == null ? 'Get estimate' : 'Retry quote',
                            ),
                          ),
                          if (estimate != null)
                            TextButton(
                              onPressed: state.loading
                                  ? null
                                  : cubit.editEstimate,
                              child: const Text('Change estimate'),
                            ),
                        ] else
                          Text(
                            'Delivery option unavailable. Choose a beneficiary again.',
                          ),
                        TextButton(
                          onPressed: () => Navigator.push(
                            context,
                            MaterialPageRoute<void>(
                              builder: (_) => DraftHistory(
                                cubit.repo,
                                cubit.country,
                                customer!['id'] as String,
                              ),
                            ),
                          ),
                          child: const Text('Saved drafts'),
                        ),
                      ],
                    );
                  },
                ),
              ),
      ),
    );
  }
}

class DraftSummary extends StatelessWidget {
  const DraftSummary(this.draft, {super.key});
  final SandboxDraft draft;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text('Estimated receipt', style: Theme.of(context).textTheme.titleMedium),
      Text(draft.receive, style: Theme.of(context).textTheme.headlineMedium),
      Text('${draft.source} · ${draft.method} · ${draft.institution}'),
      Text('1 ${draft.sourceCurrency} = ${draft.rate} ${draft.currency}'),
      if (draft.publishedSource != null)
        Text(
          'Published ${draft.publishedSource == "MANUAL" ? "manual" : "provider"} rate at draft creation',
        ),
      Text('Quoted ${draft.observedAt}'),
      const Divider(),
      Text(
        draft.simulation?['stage'] == 'SIMULATION_COMPLETE'
            ? 'Simulation complete'
            : draft.review == 'DECLINED'
            ? 'Draft declined'
            : draft.review == 'REVIEWED'
            ? 'Reviewed estimate'
            : 'Draft saved',
      ),
      if (draft.simulation case final simulation?)
        Text('Simulated total · ${displayMoney(simulation['total'])}')
      else
        const Text(
          'This estimate excludes the fee. Check the transfer below for its terms and status.',
        ),
      SelectableText('Npay reference ${draft.id}'),
    ],
  );
}

class ReadinessButton extends StatefulWidget {
  const ReadinessButton(this.repo, this.draft, {super.key});
  final FinxplorRepository repo;
  final SandboxDraft draft;
  @override
  State<ReadinessButton> createState() => _ReadinessButtonState();
}

class _ReadinessButtonState extends State<ReadinessButton>
    with WidgetsBindingObserver {
  Timer? polling;
  int attempts = 0;
  bool foreground = true;
  bool get tracking => const {
    'SUBMITTING',
    'PROVIDER_PENDING',
    'PROCESSING',
    'OUTCOME_UNKNOWN',
    'RECONCILIATION_REQUIRED',
    'RESERVED',
    'QUEUED',
  }.contains(order?['state']);
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    polling?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    foreground = state == AppLifecycleState.resumed;
    polling?.cancel();
    if (foreground) {
      attempts = 0;
      schedule();
    }
  }

  void schedule() {
    polling?.cancel();
    if (!mounted || !tracking || !foreground || attempts >= 4) return;
    polling = Timer(Duration(seconds: 5 * (1 << attempts)), () {
      if (!mounted ||
          !foreground ||
          ModalRoute.of(context)?.isCurrent != true) {
        return;
      }
      attempts++;
      if (!busy) check();
    });
  }

  bool busy = false;
  List<String> reasons = [];
  Map? terms, order;
  Future<void> submit() async {
    if (busy || terms == null) return;
    setState(() => busy = true);
    try {
      final result = await widget.repo.submit(
        widget.draft.id,
        terms!['digest'],
      );
      if (mounted) {
        setState(() {
          order = result;
          terms = null;
          reasons = [];
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          terms = null;
          reasons = ['Refresh this transfer to check its recorded status.'];
        });
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
        schedule();
      }
    }
  }

  Future<void> check() async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final result = await widget.repo.readiness(widget.draft.id);
      if (mounted) {
        setState(() {
          reasons = result.blockers;
          terms = result.terms;
          order = result.order;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          terms = null;
          reasons = ['Readiness check unavailable.'];
        });
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
        schedule();
      }
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      OutlinedButton(
        onPressed: busy ? null : check,
        child: Text(
          order == null
              ? 'Check submission requirements'
              : 'Refresh transfer status',
        ),
      ),
      if (busy) const NpayLoader(),
      for (final reason in reasons) Text(reason),
      if (order?['state'] == 'OUTCOME_UNKNOWN' ||
          order?['state'] == 'RECONCILIATION_REQUIRED')
        const Row(
          children: [
            NpayIcon(NpayArt.reconciliation),
            SizedBox(width: 12),
            Expanded(
              child: Text(
                'We are checking this transfer. Do not send it again.',
              ),
            ),
          ],
        ),
      if ((order ?? terms) case final Map values) ...[
        if (values['state'] != null)
          Text('Transfer status · ${values['state']}'),
        Text(
          'Fee · ${displayMoney({'currency': 'USD', 'amountMinor': values['feeMinor']})}',
        ),
        Text(
          'Total debit · ${displayMoney({'currency': 'USD', 'amountMinor': values['debitMinor']})}',
        ),
        Text(
          'Recipient gets · ${displayMoney({'currency': values['currency'], 'amountMinor': values['receiveMinor']})}',
        ),
        if (values['expiresAt'] != null)
          Text(
            'Terms valid until ${DateTime.parse(values['expiresAt']).toLocal()}',
          ),
        if (values['providerReference'] != null)
          SelectableText('Finxplor reference ${values['providerReference']}'),
        if (values['lastCode'] != null)
          Text('Latest check · ${values['lastCode']}'),
        if (values['actual'] case final Map actual) ...[
          Text('Reported fee · ${displayMoney(actual['fee'])}'),
          Text('Transfer total · ${displayMoney(actual['totalDebit'])}'),
          Text('Wallet debit · ${displayMoney(actual['walletDebit'])}'),
          Text('Reported receipt · ${displayMoney(actual['receive'])}'),
        ],
      ],
      if (terms != null && order == null)
        FilledButton(
          onPressed: busy ? null : submit,
          child: const Text('Submit for checker approval'),
        ),
    ],
  );
}

class DraftHistory extends StatefulWidget {
  const DraftHistory(this.repo, this.country, this.customerId, {super.key});
  final String customerId;
  final FinxplorRepository repo;
  final TransferCountry country;
  @override
  State<DraftHistory> createState() => _DraftHistoryState();
}

class _DraftHistoryState extends State<DraftHistory> {
  bool opening = false;
  Future<void> openSimulation(SandboxDraft draft) async {
    if (opening) return;
    setState(() => opening = true);
    try {
      final data = await widget.repo.api.request(
        'mobile/finxplor/simulation-quotes/${draft.id}',
      );
      if (!mounted) return;
      final recipient = data['beneficiary'];
      await Navigator.push<void>(
        context,
        MaterialPageRoute(
          builder: (_) => DeliverySimulationPage(
            repo: widget.repo,
            initial: SandboxDraft(data),
            customerLabel: 'Customer •••• ${widget.customerId.split('-').last}',
            beneficiaryName:
                "${recipient['legalName']} · ${recipient['maskedReference']}",
            purpose: recipient['purpose'],
          ),
        ),
      );
      if (mounted) {
        setState(
          () => rows = widget.repo.history(widget.country, widget.customerId),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Could not open this simulation. Refresh and try again.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  late Future<List<SandboxDraft>> rows = widget.repo.history(
    widget.country,
    widget.customerId,
  );
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text('${widget.country.name} drafts'),
      actions: [
        IconButton(
          tooltip: 'Refresh drafts',
          icon: const Icon(Icons.refresh),
          onPressed: () {
            final request = widget.repo.history(
              widget.country,
              widget.customerId,
            );
            setState(() {
              rows = request;
            });
          },
        ),
      ],
    ),
    body: FutureBuilder<List<SandboxDraft>>(
      future: rows,
      builder: (_, snapshot) => FormBody(
        children: [
          if (snapshot.connectionState != ConnectionState.done)
            const NpayLoader()
          else if (snapshot.hasError)
            const Text('Could not load saved drafts.')
          else if (snapshot.data!.isEmpty)
            const Text('No saved drafts.')
          else
            for (final draft in snapshot.data!)
              Card(
                key: ValueKey(draft.id),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      DraftSummary(draft),
                      if (draft.simulation != null)
                        OutlinedButton(
                          onPressed: opening
                              ? null
                              : () => openSimulation(draft),
                          child: const Text('Open simulation'),
                        )
                      else
                        ReadinessButton(widget.repo, draft),
                    ],
                  ),
                ),
              ),
        ],
      ),
    ),
  );
}
