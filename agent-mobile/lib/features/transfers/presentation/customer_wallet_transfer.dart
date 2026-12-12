import 'dart:convert';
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
    this.directToRecipient = false,
  });
  final AgentWorkspaceRepository repo;
  final WorkspaceRow? customer, saved;
  final String? route;
  final bool directToRecipient;
  @override
  State<CustomerWalletTransfer> createState() => _CustomerWalletTransferState();
}

class _CustomerWalletTransferState extends State<CustomerWalletTransfer> {
  WorkspaceRow? customer, recipient, review;
  Future<dynamic>? recipients;
  Future<dynamic>? customerDetails;
  late String key;
  final field = TextEditingController();
  final phoneCode = TextEditingController();
  final recipientName = TextEditingController();
  final walletNumber = TextEditingController();
  final relationship = TextEditingController();
  final purpose = TextEditingController();
  String? beneficiaryKey, submittedDetails;
  bool practiceConfirmed = false;

  bool get direct => widget.directToRecipient && widget.route != null;
  bool get practiceCodeNeeded =>
      customer?['phoneVerified'] != true &&
      customer?['transferPhoneVerificationRequired'] == false;

  Future<void> continueWithRecipient() async {
    if (busy || customer == null || !customerReady(customer!)) return;
    final mobile = walletNumber.text.replaceAll(RegExp(r'[ -]'), '');
    final validNumber = widget.route == 'BDT_BKASH'
        ? RegExp(r'^(?:\+?880|0)1[0-9]{9}$')
        : RegExp(r'^(?:\+?63|0)9[0-9]{9}$');
    final details = {
      'legalName': recipientName.text.trim(),
      'relationship': relationship.text.trim(),
      'purpose': purpose.text.trim(),
    };
    if (details.values.any((v) => v.isEmpty) || !validNumber.hasMatch(mobile)) {
      setState(
        () => error =
            'Enter the recipient name, registered mobile, relationship and transfer purpose.',
      );
      return;
    }
    if (practiceCodeNeeded && !practiceConfirmed) {
      setState(() {
        phoneCodeSent = true;
        error = null;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Local practice code: 123456')),
      );
      return;
    }
    final payload = {
      'route': widget.route,
      'version': 0,
      'walletRef': mobile,
      ...details,
    };
    final signature = jsonEncode([customer!['id'], payload]);
    if (signature != submittedDetails) {
      beneficiaryKey = widget.repo.api.key();
      submittedDetails = signature;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.repo.api.request(
        'mobile/workspace/customers/${customer!['id']}/beneficiaries',
        payload,
        beneficiaryKey!,
      );
      if (mounted) {
        setState(() {
          recipient = {
            'id': result['id'],
            'version': result['version'],
            'route': widget.route,
          };
          step = 2;
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  String? phoneRequestId;
  bool phoneCodeSent = false;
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
      // Keep the selected customer on the details/readiness screen first. The
      // transfer action is available there only after the current eligibility
      // checks pass.
      step = 0;
      customerDetails = selected['caseId'] is String
          ? widget.repo.api.request(
              'mobile/workspace/customers/${selected['caseId']}',
            )
          : null;
      if (customerReady(selected)) {
        recipients = widget.repo.api.request(
          'mobile/workspace/customers/${selected['id']}/beneficiaries',
        );
      }
    }
  }

  @override
  void dispose() {
    recipientName.dispose();
    walletNumber.dispose();
    relationship.dispose();
    purpose.dispose();
    field.dispose();
    phoneCode.dispose();
    super.dispose();
  }

  Future<void> sendPhoneVerificationCode() async {
    if (busy || customer == null) return;
    final requestId = phoneRequestId ??= widget.repo.api.key();
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.repo.sendExistingCustomerPhoneCode(
        customer!['id'],
        requestId,
      );
      if (mounted) {
        setState(() {
          phoneCodeSent = true;
          phoneCode.clear();
        });
      }
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> verifyCustomerPhone() async {
    final requestId = phoneRequestId;
    if (busy || customer == null || requestId == null || !phoneCodeSent) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.repo.verifyExistingCustomerPhoneCode(
        customer!['id'],
        requestId,
        phoneCode.text.trim(),
      );
      phoneRequestId = null;
      phoneCodeSent = false;
      phoneCode.clear();
      if (mounted) setState(() => busy = false);
      await refreshCustomer();
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void pickCustomer(WorkspaceRow r) {
    setState(() {
      customer = r;
      recipient = null;
      review = null;
      step = widget.directToRecipient ? 1 : 0;
      error = null;
      customerDetails = !direct && r['caseId'] is String
          ? widget.repo.api.request('mobile/workspace/customers/${r['caseId']}')
          : null;
      recipients = direct
          ? null
          : widget.repo.api.request(
              'mobile/workspace/customers/${r['id']}/beneficiaries',
            );
    });
  }

  bool customerReady(WorkspaceRow r) =>
      r['status'] == 'APPROVED' &&
      (r['phoneVerified'] == true ||
          r['transferPhoneVerificationRequired'] == false) &&
      r['hasConsent'] == true;

  List<String> customerBlockers(WorkspaceRow r) => [
    if (r['status'] != 'APPROVED')
      'Compliance review must be approved by Npay before a transfer.',
    if (r['phoneVerified'] != true &&
        r['transferPhoneVerificationRequired'] != false)
      'The customer phone number has not been verified.',
    if (r['hasConsent'] != true) 'The customer consent record is missing.',
  ];

  void selectCustomer(WorkspaceRow r) {
    if (direct && widget.route == 'PHP_GCASH') {
      Navigator.push(
        context,
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(
            appBar: AppBar(title: const Text('Customer')),
            body: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text('UIN ending ${r['uinSuffix'] ?? ''}'),
                const SizedBox(height: 16),
                RecordPanel(
                  icon: Icons.receipt_long,
                  title: 'Transaction history',
                  subtitle: 'View this customer’s GCash transactions.',
                  action: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => _CustomerTransferHistory(
                        widget.repo, r['id'], route: 'PHP_GCASH',
                      ),
                    ),
                  ),
                ),
                RecordPanel(
                  icon: Icons.people_outline,
                  title: 'Beneficiaries',
                  subtitle: 'View and manage this customer’s GCash recipients.',
                  action: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => BeneficiariesPage(
                        widget.repo, r['id'], route: 'PHP_GCASH',
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
      return;
    }
    for (final input in [
      recipientName,
      walletNumber,
      relationship,
      purpose,
      phoneCode,
      field,
    ]) {
      input.clear();
    }
    submittedDetails = null;
    practiceConfirmed = false;
    phoneCodeSent = false;
    phoneRequestId = null;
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
            const _TransferProgress(step: 0),
            Text('UIN ending ${selected['uinSuffix'] ?? '—'}'),
            const SizedBox(height: 12),
            Card(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: Column(
                  children: [
                    Align(
                      alignment: Alignment.centerLeft,
                      child: _StatusBadge(selected['status']),
                    ),
                    _CustomerFact(
                      'Phone',
                      selected['phoneVerified'] == true
                          ? 'Verified'
                          : 'Not verified',
                    ),
                    const _CustomerFact(
                      'Identity document',
                      'Submitted for review',
                    ),
                    _CustomerFact(
                      'Identity status',
                      titleCase(selected['status'] ?? 'DRAFT'),
                    ),
                  ],
                ),
              ),
            ),
            Card(
              child: ListTile(
                leading: const Icon(Icons.people_outline),
                title: const Text('Beneficiaries'),
                subtitle: const Text(
                  'Manage this customer’s saved recipients.',
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.push(
                  c,
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        BeneficiariesPage(widget.repo, selected['id']),
                  ),
                ),
              ),
            ),
            Card(
              child: ListTile(
                leading: const Icon(Icons.swap_horiz),
                title: const Text('Transfer history'),
                subtitle: const Text('View this customer’s transfer activity.'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.push(
                  c,
                  MaterialPageRoute<void>(
                    builder: (_) =>
                        _CustomerTransferHistory(widget.repo, selected['id']),
                  ),
                ),
              ),
            ),
            if (blockers.isNotEmpty) ...[
              const SizedBox(height: 8),
              _NoticeCard(
                icon: Icons.info_outline,
                title: 'Transfer readiness',
                children: [for (final blocker in blockers) Text(blocker)],
              ),
            ],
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
            if (selected['status'] == 'APPROVED' &&
                selected['transferPhoneVerificationRequired'] != false &&
                selected['phoneVerified'] != true) ...[
              const Text(
                'The approved customer’s phone must be verified before a transfer. Send a one-time code to the registered number and ask the customer to enter it here.',
              ),
              const SizedBox(height: 10),
              if (phoneCodeSent) ...[
                TextField(
                  controller: phoneCode,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: const InputDecoration(
                    labelText: '6-digit SMS code',
                  ),
                ),
                FilledButton(
                  onPressed: busy ? null : verifyCustomerPhone,
                  child: const Text('Verify customer phone'),
                ),
                TextButton(
                  onPressed: busy ? null : sendPhoneVerificationCode,
                  child: const Text('Resend code'),
                ),
              ] else
                FilledButton.icon(
                  onPressed: busy ? null : sendPhoneVerificationCode,
                  icon: const Icon(Icons.sms_outlined),
                  label: const Text('Send verification code'),
                ),
            ] else if (!customerReady(selected))
              const Text(
                'A transfer cannot be quoted or saved until every customer check is current. Ask the administrator to complete the review, then refresh this screen.',
              ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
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
    if (step == 1 && direct) {
      final bd = widget.route == 'BDT_BKASH';
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(bd ? 'Bangladesh - bKash' : 'Philippines - GCash'),
          const SizedBox(height: 12),
          for (final (label, controller) in [
            ('Recipient legal name', recipientName),
            (
              bd ? 'bKash registered mobile' : 'GCash registered mobile',
              walletNumber,
            ),
            ('Relationship', relationship),
            ('Purpose of transfer', purpose),
          ])
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TextField(
                controller: controller,
                enabled: !busy,
                maxLength: controller == walletNumber ? 24 : 120,
                keyboardType: controller == walletNumber
                    ? TextInputType.phone
                    : TextInputType.text,
                decoration: InputDecoration(labelText: label, counterText: ''),
              ),
            ),
          const _NoticeCard(
            icon: Icons.info_outline,
            title: 'Recipient validation',
            children: [
              Text('Confirm the registered wallet details with the customer.'),
            ],
          ),
          if (practiceCodeNeeded && phoneCodeSent && !practiceConfirmed) ...[
            TextField(
              controller: phoneCode,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Local practice code',
              ),
            ),
            TextButton(
              onPressed: () => setState(() {
                practiceConfirmed = phoneCode.text.trim() == '123456';
                error = practiceConfirmed
                    ? null
                    : 'Enter the six-digit practice code.';
              }),
              child: const Text('Confirm practice code'),
            ),
          ],
          FilledButton(
            onPressed: busy ? null : continueWithRecipient,
            child: const Text('Continue to amount'),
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
              const _TransferProgress(step: 1),
              Text(
                'Choose a recipient',
                style: Theme.of(c).textTheme.headlineSmall,
              ),
              Text('Customer · UIN ending ${customer?['uinSuffix'] ?? '—'}'),
              const SizedBox(height: 12),
              if (items.isEmpty)
                const _NoticeCard(
                  icon: Icons.account_balance_wallet_outlined,
                  title: 'No saved recipients yet',
                  children: [
                    Text(
                      'Add a recipient for this customer to continue. Verify the wallet details before saving.',
                    ),
                  ],
                ),
              for (final r in items)
                RecordPanel(
                  icon: Icons.account_balance_wallet_outlined,
                  title: r['route'] == 'BDT_BKASH'
                      ? 'Bangladesh · bKash'
                      : 'Philippines · GCash',
                  subtitle:
                      'Saved wallet · ending ${r['id'].toString().split('-').last}',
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
          const _TransferProgress(step: 2),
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
              labelText: 'You send',
              prefixText: 'AED ',
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: busy ? null : check,
            child: const Text('Get transfer quote'),
          ),
          const SizedBox(height: 8),
          const Text(
            'The quote is checked against current customer, recipient, wallet and provider conditions. No payment is collected on this screen.',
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
        const _TransferProgress(step: 3),
        Text(
          recipient!['route'] == 'BDT_BKASH'
              ? 'Bangladesh · bKash'
              : 'Philippines · GCash',
          style: Theme.of(c).textTheme.titleLarge,
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: Column(
              children: [
                for (final e in <String, String>{
                  'Source amount': money(aedMinorUnits(field.text)),
                  'Customer check': review?['customerEligible'] == true
                      ? 'Current'
                      : 'Review required',
                  'Recipient version':
                      review?['revision'] == recipient!['version']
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
                    'Recipient receives': money(
                      q['receiveMinor'],
                      q['currency'],
                    ),
                    'Expires': stamp(q['expiresAt']),
                    'Quote consent': q['hasConsent'] == true
                        ? 'Recorded'
                        : 'Pending',
                    'Payment evidence': q['paymentVerified'] == true
                        ? 'Verified'
                        : 'Pending',
                    if (q['transferId'] != null)
                      'Transfer reference': q['transferId'],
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
              ],
            ),
          ),
        ),
        if (review?['restricted'] == true)
          const Text('Operations are restricted for this wallet.'),
        if (q?['transferId'] == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 10),
            child: Text(
              'Save this as a draft for follow-up. It does not collect payment or submit a payout. Final transfer submission requires an enabled corridor, a current quote, recorded consent and independently verified payment evidence.',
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
          customer != null && step == 0
              ? 'Customer details'
              : customer != null
              ? 'Send money'
              : 'Select customer',
          direct ? 'Recipient details' : 'Select recipient',
          'Amount & quote',
          'Transfer review',
        ][step],
      ),
    ),
    bottomNavigationBar: step == 0 && customer != null
        ? SafeArea(
            top: false,
            minimum: const EdgeInsets.fromLTRB(20, 8, 20, 12),
            child: FilledButton(
              onPressed: !busy && customerReady(customer!)
                  ? () {
                      setState(() {
                        step = 1;
                        recipients ??= widget.repo.api.request(
                          'mobile/workspace/customers/${customer!['id']}/beneficiaries',
                        );
                      });
                    }
                  : null,
              child: const Text('Send money'),
            ),
          )
        : null,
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
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                direct && widget.route == 'PHP_GCASH'
                    ? 'Choose a recorded customer to view transactions and beneficiaries.'
                    : 'Choose an approved customer with verified contact and recorded consent.',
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

class _CustomerFact extends StatelessWidget {
  const _CustomerFact(this.label, this.value);
  final String label, value;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 7),
    child: Row(
      children: [
        Expanded(
          child: Text(label, style: Theme.of(context).textTheme.bodySmall),
        ),
        const SizedBox(width: 12),
        Expanded(child: Text(value, textAlign: TextAlign.end)),
      ],
    ),
  );
}

class _TransferProgress extends StatelessWidget {
  const _TransferProgress({required this.step});
  final int step;

  static const labels = ['Customer', 'Recipient', 'Amount', 'Review'];

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final active = theme.colorScheme.primary;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'STEP ${step + 1} OF ${labels.length}  ·  ${labels[step].toUpperCase()}',
            style: theme.textTheme.labelSmall?.copyWith(
              color: active,
              fontWeight: FontWeight.w800,
              letterSpacing: .45,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              for (var i = 0; i < labels.length; i++) ...[
                Expanded(
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    height: 4,
                    decoration: BoxDecoration(
                      color: i <= step
                          ? active
                          : theme.colorScheme.outlineVariant,
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                ),
                if (i != labels.length - 1) const SizedBox(width: 5),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

class _StatusBadge extends StatelessWidget {
  const _StatusBadge(this.status);
  final dynamic status;

  @override
  Widget build(BuildContext context) {
    final approved = status == 'APPROVED';
    final color = approved ? const Color(0xff166548) : const Color(0xff8a6100);
    final bg = approved ? const Color(0xffe6f2e4) : const Color(0xfffff2d6);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        child: Text(
          titleCase(status ?? 'DRAFT').toUpperCase(),
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: color,
            fontWeight: FontWeight.w800,
          ),
        ),
      ),
    );
  }
}

class _NoticeCard extends StatelessWidget {
  const _NoticeCard({
    required this.icon,
    required this.title,
    required this.children,
  });
  final IconData icon;
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
    color: const Color(0xfffff5dc),
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: const Color(0xff8a6100), size: 19),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          ...children,
        ],
      ),
    ),
  );
}

class _CustomerTransferHistory extends StatelessWidget {
  const _CustomerTransferHistory(this.repo, this.customerId, {this.route});
  final AgentWorkspaceRepository repo;
  final String customerId;
  final String? route;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(route == null ? 'Transfer history' : 'Transaction history')),
    body: FutureBuilder<dynamic>(
      future: repo.api.request(
        'mobile/workspace/transfers?customer=$customerId${route == null ? '' : '&currency=PHP'}',
      ),
      builder: (context, state) {
        if (state.connectionState == ConnectionState.waiting) {
          return const Center(child: NpayLoader());
        }
        if (state.hasError) {
          return Center(
            child: TextButton.icon(
              onPressed: () => Navigator.pushReplacement(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => _CustomerTransferHistory(repo, customerId, route: route),
                ),
              ),
              icon: const Icon(Icons.refresh),
              label: const Text('Retry transfer history'),
            ),
          );
        }
        final items = List<WorkspaceRow>.from(state.data['items'] ?? const []);
        if (items.isEmpty) {
          return const Center(
            child: Text('No transfers recorded for this customer.'),
          );
        }
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            for (final row in items)
              RecordPanel(
                icon: Icons.receipt_long,
                title: money(row['receiveMinor'], row['currency']),
                subtitle:
                    '${titleCase(row['status'])} · ${stamp(row['createdAt'])}',
              ),
          ],
        );
      },
    ),
  );
}
