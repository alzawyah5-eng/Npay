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
import 'delivery_logo.dart';
import 'transfer_customer_picker.dart';

class FinxplorPage extends StatefulWidget {
  const FinxplorPage({super.key, this.initialOptionId});
  final String? initialOptionId;
  @override
  State<FinxplorPage> createState() => _FinxplorPageState();
}

class _FinxplorPageState extends State<FinxplorPage> {
  final amount = TextEditingController();
  final recipientName = TextEditingController();
  final recipientReference = TextEditingController();
  final purpose = TextEditingController();
  final instructionForm = GlobalKey<FormState>();
  String? selected, problem;
  String? savedRecipient;
  bool editingRecipient = false;
  bool recipientReady = false;
  WorkspaceRow? customer;
  late final AgentRateCubit rates;
  @override
  void initState() {
    super.initState();
    final cubit = context.read<FinxplorCubit>();
    rates = AgentRateCubit(cubit.repo, cubit.country.currency);
    selected = widget.initialOptionId;
  }

  @override
  void dispose() {
    rates.close();
    amount.dispose();
    recipientName.dispose();
    recipientReference.dispose();
    purpose.dispose();
    super.dispose();
  }

  void quote(FinxplorCubit cubit) {
    final minor = twoDecimalMinorUnits(amount.text);
    setState(
      () => problem = selected == null
          ? 'Choose a delivery option.'
          : minor == null
          ? 'Enter a positive USD amount with up to two decimal places.'
          : null,
    );
    if (problem != null) return;
    final current = rates.state;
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
    cubit.price(
      selected!,
      minor!,
      agentRateId: current.rate?.id,
      customerId: customer!['id'] as String,
    );
  }

  Future<void> chooseRecipient(FinxplorCubit cubit) async {
    final rows = cubit.repo.api.request(
      'mobile/finxplor/customers/${customer!['id']}/recipients?optionId=$selected',
    );
    final picked = await showModalBottomSheet<Map>(
      context: context,
      builder: (sheet) => SafeArea(
        child: FutureBuilder<dynamic>(
          future: rows,
          builder: (context, snapshot) {
            if (snapshot.hasError)
              return const ListTile(
                title: Text('Could not load saved recipients.'),
              );
            if (!snapshot.hasData) return const Center(child: NpayLoader());
            final items = snapshot.data['items'] as List;
            if (items.isEmpty)
              return const ListTile(
                title: Text('No saved recipients for this delivery option.'),
              );
            return ListView(
              shrinkWrap: true,
              children: [
                for (final item in items)
                  ListTile(
                    title: Text(item['legalName']),
                    subtitle: Text(item['maskedReference']),
                    onTap: () => Navigator.pop(sheet, item),
                  ),
              ],
            );
          },
        ),
      ),
    );
    if (mounted && picked != null)
      setState(() {
        savedRecipient = picked['id'];
        recipientName.text = picked['legalName'];
        recipientReference.text = picked['maskedReference'];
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
            TransferCustomerPicker(
              AgentWorkspaceRepository(cubit.repo.api),
              (c, row) {
                final eligible =
                    row['status'] == 'APPROVED' &&
                    row['hasConsent'] == true &&
                    (row['phoneVerified'] == true ||
                        row['transferPhoneVerificationRequired'] == false);
                return RecordPanel(
                  icon: Icons.person_outline,
                  title: 'UIN ending ${row['uinSuffix']}',
                  subtitle: row['status'] == 'APPROVED' && !eligible
                      ? 'Transfer requirements pending'
                      : titleCase(row['status'] ?? 'Pending'),
                  action: eligible
                      ? () => setState(() => customer = row)
                      : null,
                );
              },
              empty: 'No assigned customers.',
            ),
          ],
        ),
      );
    }
    if (!editingRecipient) {
      return Scaffold(
        appBar: AppBar(title: const Text('Customer')),
        body: FormBody(
          children: [
            Text('UIN ending ${customer!['uinSuffix']}'),
            RecordPanel(
              icon: Icons.receipt_long,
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
              icon: Icons.people_outline,
              title: 'Beneficiaries',
              subtitle: 'Choose a saved recipient or enter a new one.',
              action: () => setState(() => editingRecipient = true),
            ),
          ],
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text('${cubit.country.name} · sandbox')),
      body: BlocBuilder<FinxplorCubit, FinxplorState>(
        builder: (context, state) {
          if (state.draft case final draft?) {
            return FormBody(
              key: ValueKey(draft.id),
              children: [
                DraftSummary(draft),
                ReadinessButton(cubit.repo, draft),
                FilledButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Done'),
                ),
              ],
            );
          }
          final chosen = state.options
              .where((o) => o.id == selected)
              .firstOrNull;
          if (state.estimate case final estimate?) {
            return FormBody(
              key: const ValueKey('recipient-review'),
              children: [
                Text(
                  estimate.publishedSource == null
                      ? 'Finxplor estimate'
                      : 'Published agent estimate',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                Text(
                  estimate.receive,
                  style: Theme.of(context).textTheme.headlineMedium,
                ),
                Text(
                  '${estimate.source} · 1 USD = ${estimate.rate} ${cubit.country.currency}',
                ),
                Text(chosen!.label),
                Text('Customer UIN ending ${customer!['uinSuffix']}'),
                const Text(
                  'This is an indicative estimate. Saving for admin review does not collect payment or send funds.',
                ),
                Text('Recipient: ${recipientName.text}'),
                Text('Purpose: ${purpose.text}'),
                if (state.error != null) Text(state.error!),
                FilledButton(
                  onPressed: state.loading
                      ? null
                      : () {
                          cubit.requestReview(
                            recipientName.text,
                            recipientReference.text,
                            purpose.text,
                            savedRecipient: savedRecipient,
                          );
                        },
                  child: const Text('Save for admin review'),
                ),
                OutlinedButton(
                  onPressed: state.loading ? null : cubit.editEstimate,
                  child: const Text('Change estimate'),
                ),
              ],
            );
          }
          final initial = state.options
              .where((o) => o.id == widget.initialOptionId)
              .firstOrNull;
          final branches = widget.initialOptionId == null
              ? state.options
              : state.options.where(
                  (o) =>
                      initial != null &&
                      o.method == initial.method &&
                      o.institution.trim().toLowerCase() ==
                          initial.institution.trim().toLowerCase(),
                );
          final referenceLabel = switch (chosen?.method) {
            'UPI' => 'Recipient UPI ID',
            'COTC' => 'Recipient contact number for cash pickup',
            _
                when RegExp(
                  r'jazz\s*cash|easy\s*paisa',
                  caseSensitive: false,
                ).hasMatch(chosen?.institution ?? '') =>
              'Recipient mobile wallet number',
            _ => 'Recipient bank account number',
          };
          if (!recipientReady) {
            return FormBody(
              key: const ValueKey('beneficiary'),
              children: [
                Text(
                  'Delivery option',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                for (final option in branches)
                  ListTile(
                    selected: selected == option.id,
                    leading: deliveryLogo(option),
                    title: Text(option.label),
                    subtitle: option.estimateOnly
                        ? const Text('Estimate only')
                        : null,
                    trailing: Icon(
                      selected == option.id
                          ? Icons.radio_button_checked
                          : Icons.radio_button_off,
                    ),
                    onTap: state.loading
                        ? null
                        : () => setState(() {
                            selected = option.id;
                            savedRecipient = null;
                            recipientName.clear();
                            recipientReference.clear();
                            problem = null;
                          }),
                  ),
                if (state.loading) const NpayLoader(),
                if (branches.isEmpty && !state.loading)
                  OutlinedButton(
                    onPressed: cubit.load,
                    child: const Text('Refresh delivery options'),
                  ),
                if (chosen != null) ...[
                  Form(
                    key: instructionForm,
                    child: Column(
                      children: [
                        TextButton(
                          onPressed: state.loading
                              ? null
                              : () {
                                  if (savedRecipient == null) {
                                    chooseRecipient(cubit);
                                    return;
                                  }
                                  setState(() {
                                    savedRecipient = null;
                                    recipientName.clear();
                                    recipientReference.clear();
                                  });
                                },
                          child: Text(
                            savedRecipient == null
                                ? 'Choose a saved beneficiary'
                                : 'Enter a new beneficiary',
                          ),
                        ),
                        for (final (label, controller, limit) in [
                          ('Recipient legal name', recipientName, 120),
                          (referenceLabel, recipientReference, 100),
                          ('Transfer purpose', purpose, 120),
                        ])
                          TextFormField(
                            controller: controller,
                            maxLength: limit,
                            enabled: !state.loading,
                            readOnly:
                                savedRecipient != null && controller != purpose,
                            decoration: InputDecoration(labelText: label),
                            validator: (v) => v == null || v.trim().isEmpty
                                ? 'Required'
                                : null,
                          ),
                      ],
                    ),
                  ),
                  FilledButton(
                    onPressed: () {
                      if (instructionForm.currentState!.validate())
                        setState(() => recipientReady = true);
                    },
                    child: const Text('Continue to amount'),
                  ),
                ],
              ],
            );
          }
          final estimateOnly =
              chosen?.estimateOnly ??
              (state.options.isNotEmpty &&
                  state.options.every((o) => o.estimateOnly));
          return FormBody(
            children: [
              BlocBuilder<AgentRateCubit, AgentRateState>(
                bloc: rates,
                builder: (context, pricing) {
                  final rate = pricing.rate;
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      rate == null
                          ? (pricing.failed
                                ? 'Agent pricing unavailable'
                                : pricing.ready
                                ? 'No published agent rate'
                                : 'Loading agent rate…')
                          : '1 USD = ${rate.rate} ${cubit.country.currency}',
                    ),
                    // subtitle: rate == null
                    //     ? null
                    //     : Text(
                    //         'Published ${rate.source == "MANUAL" ? "manual" : "provider"} rate · indicative',
                    //       ),
                    // trailing: IconButton(
                    //   tooltip: 'Refresh agent rate',
                    //   icon: const Icon(Icons.refresh),
                    //   onPressed: rates.refresh,
                    // ),
                  );
                },
              ),
              if (state.loading) const NpayLoader(),
              if (branches.isEmpty && !state.loading) ...[
                Text(
                  state.error ??
                      'Finxplor returned no usable delivery options for this country.',
                ),
                OutlinedButton(
                  onPressed: cubit.load,
                  child: const Text('Refresh options'),
                ),
              ],
              if (branches.isNotEmpty) ...[
                ListTile(
                  title: Text(recipientName.text),
                  subtitle: Text(chosen!.label),
                  trailing: TextButton(
                    onPressed: state.loading
                        ? null
                        : () => setState(() => recipientReady = false),
                    child: const Text('Change beneficiary'),
                  ),
                ),
                TextField(
                  controller: amount,
                  enabled: !state.loading,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(
                    labelText: 'Send amount in USD',
                  ),
                ),
                if (estimateOnly)
                  const Text(
                    'You can check the estimated receiving amount. Permission to send to this destination is unverified.',
                  ),
                if (problem != null || state.error != null)
                  Text(problem ?? state.error!),
                FilledButton(
                  onPressed: state.loading ? null : () => quote(cubit),
                  child: const Text('Get estimate'),
                ),
              ],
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
      Text('1 USD = ${draft.rate} ${draft.currency}'),
      if (draft.publishedSource != null)
        Text(
          'Published ${draft.publishedSource == "MANUAL" ? "manual" : "provider"} rate at draft creation',
        ),
      Text('Quoted ${draft.observedAt}'),
      const Divider(),
      Text(
        draft.review == 'DECLINED'
            ? 'Draft declined'
            : draft.review == 'REVIEWED'
            ? 'Reviewed estimate'
            : 'Draft saved',
      ),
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
        const Text('We are checking this transfer. Do not send it again.'),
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
