import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../core/api.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../agent_workspace/presentation/beneficiaries.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';

class CustomerWalletTransfer extends StatefulWidget {
  const CustomerWalletTransfer(
    this.repo, {
    super.key,
    this.customer,
    this.saved,
    this.route,
  });
  final AgentWorkspaceRepository repo;
  final WorkspaceRow? customer, saved;
  final String? route;
  @override
  State<CustomerWalletTransfer> createState() => _CustomerWalletTransferState();
}

class _CustomerWalletTransferState extends State<CustomerWalletTransfer> {
  WorkspaceRow? customer, recipient, review;
  Future<dynamic>? recipients;
  Future<dynamic>? customerDetails;
  late String key;
  final field = TextEditingController();
  int step = 0;
  bool busy = false;
  String? error, saved;
  @override
  void initState() {
    super.initState();
    key = widget.repo.api.key();
    if (widget.saved case final draft?) {
      customer = {'id': draft['customerId']};
      recipient = {
        'id': draft['beneficiaryId'],
        'version': draft['revision'],
        'route': draft['route'],
      };
      final minor = BigInt.parse(draft['amountMinor']);
      field.text =
          '${minor ~/ BigInt.from(100)}.${(minor % BigInt.from(100)).toString().padLeft(2, '0')}';
      saved = draft['id'];
      step = 2;
      check();
    } else if (widget.customer != null) {
      final selected = widget.customer!;
      customer = selected;
      if (customerReady(selected)) {
        step = 1;
        recipients = widget.repo.api.request(
          'mobile/workspace/customers/${selected['id']}/beneficiaries',
        );
      } else {
        customerDetails = selected['caseId'] is String
            ? widget.repo.api.request(
                'mobile/workspace/customers/${selected['caseId']}',
              )
            : null;
      }
    }
  }

  @override
  void dispose() {
    field.dispose();
    super.dispose();
  }

  void pickCustomer(WorkspaceRow r) {
    setState(() {
      customer = r;
      recipient = null;
      review = null;
      step = 1;
      error = null;
      recipients = widget.repo.api.request(
        'mobile/workspace/customers/${r['id']}/beneficiaries',
      );
    });
  }

  bool customerReady(WorkspaceRow r) =>
      r['status'] == 'APPROVED' &&
      r['phoneVerified'] == true &&
      r['hasConsent'] == true;

  List<String> customerBlockers(WorkspaceRow r) => [
    if (r['status'] != 'APPROVED')
      'Compliance review must be approved by Npay before a transfer.',
    if (r['phoneVerified'] != true)
      'The customer phone number has not been verified.',
    if (r['hasConsent'] != true) 'The customer consent record is missing.',
  ];

  void selectCustomer(WorkspaceRow r) {
    if (customerReady(r)) {
      pickCustomer(r);
      return;
    }
    setState(() {
      customer = r;
      recipient = null;
      review = null;
      step = 0;
      error = null;
      customerDetails = r['caseId'] is String
          ? widget.repo.api.request('mobile/workspace/customers/${r['caseId']}')
          : null;
    });
  }

  Future<void> refreshCustomer() async {
    if (busy || customer == null) return;
    final id = customer!['id'];
    setState(() {
      busy = true;
      error = null;
    });
    try {
      var page = await widget.repo.records('customers');
      WorkspaceRow? latest;
      for (var scanned = 0; scanned < 1000; scanned += page.items.length) {
        latest = page.items.where((row) => row['id'] == id).firstOrNull;
        if (latest != null || page.next == null || page.items.isEmpty) break;
        page = await widget.repo.records('customers', page.next);
      }
      final fresh = latest;
      if (fresh == null) {
        throw StateError('Customer is no longer available in this workspace.');
      }
      if (!mounted) return;
      if (customerReady(fresh)) {
        pickCustomer(fresh);
      } else {
        setState(() {
          customer = fresh;
          customerDetails = fresh['caseId'] is String
              ? widget.repo.api.request(
                  'mobile/workspace/customers/${fresh['caseId']}',
                )
              : null;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Map<String, dynamic> get payload => {
    'customerId': customer!['id'],
    'beneficiaryId': recipient!['id'],
    'amountMinor': aedMinorUnits(field.text),
    'revision': recipient!['version'],
  };
  Future<void> check() async {
    if (busy) return;
    if (aedMinorUnits(field.text) == null) {
      setState(
        () => error =
            'Enter a positive AED amount with up to two decimal places.',
      );
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = WorkspaceRow.from(
        await widget.repo.api.request(
          'mobile/agent-requests/quote-review',
          payload,
        ),
      );
      if (mounted) {
        setState(() {
          review = result;
          step = 3;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> save() async {
    if (busy || saved != null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final res = await widget.repo.api.request(
        'mobile/agent-requests/drafts',
        payload,
        key,
      );
      if (mounted) setState(() => saved = res['id']);
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget buildPage(BuildContext c) {
    if (step == 0) {
      final selected = customer;
      if (selected != null) {
        final blockers = customerBlockers(selected);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Transfer readiness', style: Theme.of(c).textTheme.titleLarge),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.person_outline),
              title: Text('UIN ending ${selected['uinSuffix'] ?? 'unknown'}'),
              subtitle: Text(titleCase(selected['status'] ?? 'DRAFT')),
            ),
            for (final blocker in blockers)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.info_outline),
                title: Text(blocker),
              ),
            if (customerDetails != null)
              FutureBuilder(
                future: customerDetails,
                builder: (c, state) {
                  if (state.hasError) {
                    return const Text(
                      'Customer review details could not be loaded. Refresh to try again.',
                    );
                  }
                  if (!state.hasData) return const NpayLoader();
                  final info = state.data as Map;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (info['decisionReason'] is String)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('Compliance decision'),
                          subtitle: Text(info['decisionReason']),
                        ),
                      if (info['documentSides'] is List)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('ID images received'),
                          subtitle: Text(
                            (info['documentSides'] as List).join(', '),
                          ),
                        ),
                      if (info['passedChecks'] is List)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: const Text('Independent checks'),
                          subtitle: Text(
                            (info['passedChecks'] as List).isEmpty
                                ? 'Pending'
                                : (info['passedChecks'] as List).join(', '),
                          ),
                        ),
                    ],
                  );
                },
              ),
            const SizedBox(height: 8),
            const Text(
              'A transfer cannot be quoted or saved until every customer check is current. Ask the administrator to complete the review, then refresh this screen.',
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: busy ? null : refreshCustomer,
              icon: const Icon(Icons.refresh),
              label: const Text('Refresh customer status'),
            ),
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      customer = null;
                      customerDetails = null;
                      error = null;
                    }),
              child: const Text('Choose another customer'),
            ),
          ],
        );
      }
      return Column(
        children: [
          RecordList(
            widget.repo,
            'customers',
            (c, r) {
              return RecordPanel(
                icon: Icons.person_outline,
                title: 'UIN •••• ${r['uinSuffix']}',
                subtitle: titleCase(r['status'] ?? 'Draft'),
                action: () => selectCustomer(r),
              );
            },
            search: true,
            empty: 'Your assigned customers will appear here.',
          ),
        ],
      );
    }
    if (step == 1) {
      return FutureBuilder(
        future: recipients,
        builder: (c, s) {
          if (s.hasError) {
            return OutlinedButton(
              onPressed: () => pickCustomer(customer!),
              child: const Text('Retry recipients'),
            );
          }
          if (!s.hasData) return const NpayLoader();
          final items = List<WorkspaceRow>.from(s.data['items'])
              .where((r) => widget.route == null || r['route'] == widget.route)
              .toList();
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (items.isEmpty)
                const Text(
                  'This customer has no registered wallet beneficiaries.',
                ),
              for (final r in items)
                RecordPanel(
                  icon: Icons.account_balance_wallet_outlined,
                  title: r['route'] == 'BDT_BKASH'
                      ? 'Bangladesh · bKash'
                      : 'Philippines · GCash',
                  subtitle:
                      'Recipient •••• ${r['id'].toString().split('-').last} · Revision ${r['version']}',
                  action: () => setState(() {
                    recipient = r;
                    field.clear();
                    step = 2;
                    key = widget.repo.api.key();
                  }),
                ),
              OutlinedButton(
                onPressed: () async {
                  await Navigator.push(
                    c,
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          BeneficiariesPage(widget.repo, customer!['id']),
                    ),
                  );
                  if (mounted) pickCustomer(customer!);
                },
                child: const Text('Manage beneficiaries'),
              ),
            ],
          );
        },
      );
    }
    if (step == 2) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            recipient!['route'] == 'BDT_BKASH'
                ? 'Bangladesh · bKash'
                : 'Philippines · GCash',
          ),
          const SizedBox(height: 12),
          TextField(
            controller: field,
            readOnly: saved != null,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: const InputDecoration(
              labelText: 'Send amount',
              prefixText: 'AED ',
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy ? null : check,
            child: const Text('Check quote & payment'),
          ),
        ],
      );
    }
    final q = review?['quote'] as Map?;
    final eligible =
        review?['restricted'] == false &&
        review?['customerEligible'] == true &&
        review?['revision'] == recipient!['version'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          recipient!['route'] == 'BDT_BKASH'
              ? 'Bangladesh · bKash'
              : 'Philippines · GCash',
          style: Theme.of(c).textTheme.titleLarge,
        ),
        for (final e in <String, String>{
          'Source amount': money(aedMinorUnits(field.text)),
          'Customer check': review?['customerEligible'] == true
              ? 'Current'
              : 'Review required',
          'Recipient version': review?['revision'] == recipient!['version']
              ? 'Current'
              : 'Recipient changed',
          'Quote': q == null
              ? 'Awaiting a quote for this customer, beneficiary and amount'
              : q['expired'] == true
              ? 'Expired'
              : 'Available',
          if (q != null) ...{
            'Quote reference': q['reference'],
            'Exchange rate': q['rate'],
            'Fee': money(q['feeMinor']),
            'Total wallet debit': money(q['totalMinor']),
            'Recipient receives': money(q['receiveMinor'], q['currency']),
            'Expires': stamp(q['expiresAt']),
            'Quote consent': q['hasConsent'] == true ? 'Recorded' : 'Pending',
            'Payment evidence': q['paymentVerified'] == true
                ? 'Verified'
                : 'Pending',
            if (q['transferId'] != null) 'Transfer reference': q['transferId'],
            if (q['transferStatus'] != null)
              'Transfer status': titleCase(q['transferStatus']),
          },
          'Saved draft': ?saved,
        }.entries)
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(e.key),
            subtitle: SelectableText(e.value),
          ),
        if (review?['restricted'] == true)
          const Text('Operations are restricted for this wallet.'),
        if (q?['transferId'] == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 10),
            child: Text(
              'A wallet draft can be saved for follow-up. Payout requires an enabled corridor, current quote, consent and verified payment evidence.',
            ),
          ),
        if (saved == null && q?['transferId'] == null)
          FilledButton(
            onPressed: busy || !eligible ? null : save,
            child: const Text('Save transfer draft'),
          ),
        OutlinedButton(
          onPressed: busy ? null : check,
          child: const Text('Refresh evidence'),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: Text(
        [
          customer != null ? 'Transfer readiness' : 'Select customer',
          'Select recipient',
          'Amount & quote',
          'Transfer review',
        ][step],
      ),
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          if (busy)
            const NpayLoader()
          else
            LinearProgressIndicator(value: (step + 1) / 4),
          const SizedBox(height: 16),
          if (step == 0 && customer == null)
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: Text(
                'Choose an approved customer with verified contact and recorded consent.',
              ),
            ),
          buildPage(c),
          if (error != null)
            Text(
              error!,
              style: TextStyle(color: Theme.of(c).colorScheme.error),
            ),
          if (step > 0 && saved == null)
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      step--;
                      review = null;
                      error = null;
                      key = widget.repo.api.key();
                    }),
              child: const Text('Previous step'),
            ),
        ],
      ),
    ),
  );
}
