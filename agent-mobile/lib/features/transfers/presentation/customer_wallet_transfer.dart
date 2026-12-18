import 'saved_beneficiary_tile.dart';
import '../../../shared/npay_icon.dart';
import 'transfer_quote_widgets.dart';
import 'dart:async';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../../shared/transfer_action_bar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../bloc/agent_rate_cubit.dart';
import '../data/finxplor_repository.dart';
import '../../../core/api.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../agent_workspace/presentation/beneficiaries.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';
import 'transfer_customer_picker.dart';
import '../bloc/finxplor_cubit.dart';
import '../data/finxplor_repository.dart';
import 'finxplor_page.dart';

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
  Future<dynamic>? recipients, caseDetails;
  late String key;
  final field = TextEditingController();
  final phoneCode = TextEditingController();
  Timer? quoteExpiry;
  Future<WorkspaceRow>? walletSummary;
  bool get direct => widget.directToRecipient && widget.route != null;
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
      caseDetails = loadCase(selected);
      // Keep the selected customer on the details/readiness screen first. The
      // transfer action is available there only after the current eligibility
      // checks pass.
      step = 0;
      if (customerReady(selected)) {
        recipients = widget.repo.api.request(
          'mobile/workspace/customers/${selected['id']}/beneficiaries',
        );
      }
    }
  }

  @override
  void dispose() {
    quoteExpiry?.cancel();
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

  Future<dynamic>? loadCase(WorkspaceRow row) => row['caseId'] == null
      ? null
      : widget.repo.api.request('mobile/workspace/customers/${row['caseId']}');

  void pickCustomer(WorkspaceRow r) {
    setState(() {
      customer = r;
      quoteExpiry?.cancel();
      saved = null;
      field.clear();
      key = widget.repo.api.key();
      recipient = null;
      review = null;
      step = widget.directToRecipient ? 1 : 0;
      error = null;
      recipients = widget.repo.api.request(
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

  Future<WorkspaceRow?> chooseSaved(WorkspaceRow owner) =>
      Navigator.push<WorkspaceRow>(
        context,
        MaterialPageRoute(
          builder: (_) => BeneficiariesPage(
            widget.repo,
            owner['id'],
            customerTitle: customerLabel(owner),
            route: widget.route,
            selectForTransfer: customerReady(owner),
            onDeliverySelected: (entry, beneficiary) async {
              final repository = FinxplorRepository(widget.repo.api);
              await Navigator.push<void>(
                context,
                MaterialPageRoute(
                  builder: (_) => BlocProvider(
                    create: (_) =>
                        FinxplorCubit(repository, entry.country)..load(),
                    child: FinxplorPage(
                      initialOptionId: entry.option.id,
                      initialCustomer: owner,
                      initialBeneficiary: beneficiary,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      );

  void useSaved(WorkspaceRow owner, WorkspaceRow selected) {
    if (!customerReady(owner) ||
        owner['id'] != selected['customerId'] ||
        (widget.route != null && selected['route'] != widget.route)) {
      return;
    }
    setState(() {
      quoteExpiry?.cancel();
      customer = owner;
      recipient = selected;
      field.clear();
      review = null;
      saved = null;
      error = null;
      key = widget.repo.api.key();
      step = 2;
    });
  }

  Future<void> selectCustomer(WorkspaceRow r) async {
    if (direct && customerReady(r)) {
      final wallet = widget.route == 'PHP_GCASH' ? 'GCash' : 'bKash';
      final picked = await Navigator.push<WorkspaceRow>(
        context,
        MaterialPageRoute<WorkspaceRow>(
          builder: (pageContext) => Scaffold(
            appBar: AppBar(title: const Text('Customer')),
            body: ListView(
              padding: const EdgeInsets.all(20),
              children: [
                Text(customerLabel(r)),
                const SizedBox(height: 16),
                RecordPanel(
                  art: NpayArt.report,
                  title: 'Transaction history',
                  subtitle: 'View this customer’s $wallet transactions.',
                  action: () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => _CustomerTransferHistory(
                        widget.repo,
                        r['id'],
                        route: widget.route,
                      ),
                    ),
                  ),
                ),
                RecordPanel(
                  art: NpayArt.beneficiary,
                  title: 'Beneficiaries',
                  subtitle:
                      'View and manage this customer’s $wallet recipients.',
                  action: () async {
                    final selected = await chooseSaved(r);
                    if (selected != null && pageContext.mounted) {
                      Navigator.pop(pageContext, selected);
                    }
                  },
                ),
              ],
            ),
          ),
        ),
      );
      if (mounted && picked != null) useSaved(r, picked);
      return;
    }
    for (final input in [phoneCode, field]) {
      input.clear();
    }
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
      caseDetails = loadCase(r);
      error = null;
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
  Future<void> check({bool issue = false}) async {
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
          issue
              ? 'mobile/agent-requests/wallet-quotes'
              : 'mobile/agent-requests/quote-review',
          payload,
          issue ? key : null,
        ),
      );
      if (mounted) {
        setState(() {
          review = result;
          step = issue && currentQuote ? 3 : 2;
          if (issue && result['quote']?['expired'] == true) {
            key = widget.repo.api.key();
          }
          quoteExpiry?.cancel();
          final expires = DateTime.tryParse(
            result['quote']?['expiresAt']?.toString() ?? '',
          );
          if (expires != null && expires.isAfter(DateTime.now())) {
            quoteExpiry = Timer(expires.difference(DateTime.now()), () {
              if (mounted) setState(() {});
            });
          }
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => error = errorText(e));
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(error!)));
      }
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
            const TransferProgress(step: 0),
            Text(
              customerLabel(selected),
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Card(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 9, 14, 9),
                child: Column(
                  children: [
                    Align(
                      alignment: Alignment.centerLeft,
                      child: _StatusBadge(selected['status']),
                    ),
                    TransferFact(
                      'Phone',
                      selected['phoneVerified'] == true
                          ? 'Verified'
                          : 'Not verified',
                    ),
                    if (selected['caseId'] != null)
                      FutureBuilder<dynamic>(
                        future: caseDetails,
                        builder: (context, result) {
                          final sides = result.data?['documentSides'] as List?;
                          return TransferFact(
                            'ID images received',
                            result.hasError
                                ? 'Unavailable'
                                : sides == null
                                ? 'Loading…'
                                : sides.isEmpty
                                ? 'None'
                                : sides.join(', '),
                          );
                        },
                      ),
                    TransferFact(
                      'Identity status',
                      titleCase(selected['status'] ?? 'DRAFT'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 6),
            Card(
              child: ListTile(
                dense: true,
                visualDensity: const VisualDensity(vertical: -2),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14),
                minVerticalPadding: 6,
                leading: const NpayIcon(NpayArt.beneficiary),
                title: const Text(
                  'Beneficiaries',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                ),
                subtitle: const Text(
                  'Manage saved recipients',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12),
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () async {
                  final picked = await chooseSaved(selected);
                  if (mounted && picked != null) useSaved(selected, picked);
                },
              ),
            ),
            const SizedBox(height: 6),
            Card(
              child: ListTile(
                dense: true,
                visualDensity: const VisualDensity(vertical: -2),
                contentPadding: const EdgeInsets.symmetric(horizontal: 14),
                minVerticalPadding: 6,
                leading: const NpayIcon(NpayArt.transactions),
                title: const Text(
                  'Transfer history',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                ),
                subtitle: const Text(
                  'View customer transfers',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12),
                ),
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
                      error = null;
                    }),
              child: const Text('Choose another customer'),
            ),
          ],
        );
      }
      return Column(
        children: [
          TransferCustomerPicker(widget.repo, (c, r) {
            return RecordPanel(
              art: NpayArt.customer,
              title: customerLabel(r),
              subtitle: titleCase(r['status'] ?? 'Draft'),
              action: () => selectCustomer(r),
            );
          }, empty: 'Your organization’s customers will appear here.'),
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
          if (s.connectionState != ConnectionState.done || !s.hasData) {
            return const NpayLoader();
          }
          final items = ownedBeneficiaries(
            s.data,
            customer!['id'],
            route: widget.route,
          );
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const TransferProgress(step: 1),
              Text(
                'Choose a beneficiary',
                style: Theme.of(c).textTheme.headlineSmall,
              ),
              Text(customerLabel(customer!)),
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
              SavedBeneficiaryPages(
                key: ValueKey((customer!['id'], widget.route)),
                tiles: [
                  for (final r in items)
                    SavedBeneficiaryTile(
                      r,
                      onTap: () => useSaved(customer!, r),
                    ),
                ],
              ),
              OutlinedButton(
                onPressed: () async {
                  final picked = await chooseSaved(customer!);
                  if (!mounted) return;
                  if (picked != null) {
                    useSaved(customer!, picked);
                  } else {
                    setState(() {
                      recipients = widget.repo.api.request(
                        'mobile/workspace/customers/${customer!['id']}/beneficiaries',
                      );
                    });
                  }
                },
                child: const Text('Manage beneficiaries'),
              ),
            ],
          );
        },
      );
    }
    return walletStep(c);
  }

  Map? get quote => review?['quote'] as Map?;
  bool get synthetic => quote?['synthetic'] == true;
  Future<void> simulate(String stage, int nextStep) async {
    if (busy || !synthetic || !currentQuote) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await widget.repo.api.request(
        'mobile/agent-requests/wallet-quotes/${quote!['reference']}/steps',
        {'stage': stage},
      );
      if (mounted) {
        setState(() {
          review = WorkspaceRow.from(result);
          step = nextStep;
          if (step == 5) walletSummary = widget.repo.home();
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(errorText(e))));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  bool get eligible =>
      review?['restricted'] == false &&
      review?['customerEligible'] == true &&
      review?['revision'] == recipient?['version'];
  bool get currentQuote {
    final end = DateTime.tryParse(quote?['expiresAt']?.toString() ?? '');
    return eligible &&
        quote?['sendMinor'] == aedMinorUnits(field.text) &&
        quote?['currency'] == currency &&
        quote?['reference'] is String &&
        quote?['expired'] == false &&
        end != null &&
        end.isAfter(DateTime.now());
  }

  bool get isBangladesh => recipient?['route'] == 'BDT_BKASH';
  String get walletName => isBangladesh ? 'bKash' : 'GCash';
  String get currency => isBangladesh ? 'BDT' : 'PHP';

  String partyLabel(WorkspaceRow? party, String referenceType) {
    if (party != null && party['customerCode'] != null) {
      return customerLabel(party);
    }
    final name = party?['displayName'] ?? party?['legalName'];
    if (name is String && name.trim().isNotEmpty) return name;
    final ref = (party?['uinSuffix'] ?? party?['id'])?.toString() ?? '';
    return ref.isEmpty
        ? 'Unavailable'
        : '$referenceType •••• ${ref.length > 8 ? ref.substring(ref.length - 8) : ref}';
  }

  Widget walletStep(BuildContext c) {
    final q = quote;
    final received = money(q?['receiveMinor'], currency);
    final fee = money(q?['feeMinor']);
    final debit = money(q?['totalMinor']);
    final rate = q?['rate'] == null ? '—' : "1 AED = ${q!['rate']} $currency";
    final consent = q?['hasConsent'] == true;
    final paid = q?['paymentVerified'] == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(isBangladesh ? 'Bangladesh · bKash' : 'Philippines · GCash'),
        const SizedBox(height: 10),
        TransferProgress(step: step),
        if (synthetic) const Text('Synthetic transfer · No funds will move.'),
        if (step == 2) ...[
          TransferSendCard(
            controller: field,
            readOnly: busy || saved != null,
            onChanged: (_) => setState(() {
              quoteExpiry?.cancel();
              review = null;
              key = widget.repo.api.key();
              error = null;
            }),
          ),
          if (currentQuote)
            TransferAmountSummary(
              currency: currency,
              received: received,
              rate: rate,
              fee: fee,
              debit: debit,
            )
          else
            BlocProvider(
              key: ValueKey(currency),
              create: (_) => AgentRateCubit(
                FinxplorRepository(widget.repo.api),
                currency,
                baseCurrency: 'AED',
              ),
              child: BlocBuilder<AgentRateCubit, AgentRateState>(
                builder: (context, state) {
                  final published = state.rate;
                  final price =
                      published != null &&
                          published.expiresAt.isAfter(DateTime.now())
                      ? published
                      : null;
                  final minor = BigInt.tryParse(
                    aedMinorUnits(field.text) ?? '',
                  );
                  final feeMinor = BigInt.from(simulatedAedServiceFeeMinor);
                  return TransferAmountSummary(
                    currency: currency,
                    estimate: true,
                    received: money(
                      minor == null
                          ? null
                          : price?.estimateMinor(minor).toString(),
                      currency,
                    ),
                    rate: price == null
                        ? (state.failed
                              ? 'Rate unavailable'
                              : state.ready
                              ? 'No current published rate'
                              : 'Loading rate...')
                        : '1 AED = ${price.rate} $currency',
                    fee: money(feeMinor.toString()),
                    debit: money(
                      minor == null ? null : (minor + feeMinor).toString(),
                    ),
                  );
                },
              ),
            ),
          if (q != null) TransferFact('Quote expires', stamp(q['expiresAt'])),
          if (review != null && !currentQuote)
            Text(
              !eligible
                  ? (review?['revision'] != recipient?['version']
                        ? 'Recipient changed'
                        : 'Customer or wallet requires review.')
                  : q == null
                  ? 'No current quote for this recipient and amount.'
                  : 'A current matching quote is required. Request a new quote.',
            ),
          if (saved != null) TransferFact('Saved draft', saved!),
          if (review != null &&
              !synthetic &&
              saved == null &&
              eligible &&
              q?['transferId'] == null)
            OutlinedButton(
              onPressed: busy ? null : save,
              child: const Text('Save transfer draft'),
            ),
        ] else if (step == 3) ...[
          TransferFact('Sender', partyLabel(customer, 'UIN')),
          TransferFact('Recipient', partyLabel(recipient, 'Beneficiary')),
          TransferFact(
            'Wallet',
            [
              walletName,
              if (recipient?['maskedWallet'] != null)
                recipient!['maskedWallet'],
            ].join(' '),
          ),
          TransferFact('Send amount', money(q?['sendMinor'])),
          TransferFact('Service fee', fee),
          TransferFact('Wallet debit', debit),
          TransferFact('Recipient gets', received),
          TransferFact('Exchange rate', rate),
          _NoticeCard(
            icon: Icons.info_outline,
            title: 'Customer consent',
            children: [
              Text(
                consent
                    ? 'Consent recorded for this quote.'
                    : synthetic
                    ? 'Simulate customer consent for these quoted terms.'
                    : 'Awaiting consent for this exact quote through the approved collection process.',
              ),
            ],
          ),
        ] else if (step == 4) ...[
          TransferFact('Total payable', debit),
          TransferFact(
            'Payment evidence',
            paid ? 'Verified' : 'Awaiting verification',
          ),
          TransferFact('Quote reference', q?['reference'] ?? '—'),
        ] else ...[
          TransferFact(
            'KYC & screening',
            review?['customerEligible'] == true
                ? 'Eligible'
                : 'Review required',
          ),
          TransferFact(
            'Quote & consent',
            currentQuote && consent ? 'Recorded' : 'Review required',
          ),
          TransferFact(
            'Payment evidence',
            paid ? 'Verified' : 'Awaiting verification',
          ),
          FutureBuilder<WorkspaceRow>(
            future: walletSummary,
            builder: (_, snapshot) => TransferFact(
              'Available capacity',
              snapshot.hasError
                  ? 'Unavailable'
                  : money(snapshot.data?['wallet']?['availableMinor']),
            ),
          ),
          TransferFact('Wallet debit', debit),
          TransferFact('Recipient gets', received),
          if (q?['transferId'] != null) ...[
            TransferFact('Transfer reference', q!['transferId']),
            TransferFact('Transfer status', titleCase(q['transferStatus'])),
          ] else if (synthetic)
            const Text(
              'Confirm to finish the simulation and record it for the administrator.',
            )
          else
            const Text(
              'Payout submission is unavailable for this wallet route.',
            ),
        ],
        if (step > 2 && !currentQuote)
          const Text(
            'This quote is no longer current. Refresh the quote before continuing.',
          ),
      ],
    );
  }

  Widget walletAction() {
    String label;
    VoidCallback? action;
    if (step == 2) {
      label = currentQuote ? 'Review quote' : 'Get transfer quote';
      action = currentQuote
          ? () => setState(() => step = 3)
          : () => check(issue: true);
    } else if (synthetic && quote?['stage'] == 'SIMULATION_COMPLETE') {
      label = 'Done';
      action = () => Navigator.pop(context);
    } else if (!currentQuote) {
      label = 'Refresh quote';
      action = () {
        if (synthetic) key = widget.repo.api.key();
        check(issue: true);
      };
    } else if (synthetic) {
      label = switch (step) {
        3 => 'Simulate consent',
        4 => 'Simulate payment',
        _ => 'Confirm synthetic transfer',
      };
      action = () => simulate(switch (step) {
        3 => 'CONSENT_SIMULATED',
        4 => 'PAYMENT_SIMULATED',
        _ => 'SIMULATION_COMPLETE',
      }, step == 3 ? 4 : 5);
    } else if (step == 3 && quote?['hasConsent'] == true) {
      label = 'Continue to payment evidence';
      action = () => setState(() => step = 4);
    } else if (step == 4 && quote?['paymentVerified'] == true) {
      label = 'Review confirmation';
      action = () => setState(() {
        walletSummary = widget.repo.home();
        step = 5;
      });
    } else {
      label = step == 3
          ? 'Refresh consent status'
          : step == 4
          ? 'Refresh payment evidence'
          : 'Refresh transfer status';
      action = () => refreshEvidence(step);
    }
    return TransferActionBar(
      child: FilledButton(onPressed: busy ? null : action, child: Text(label)),
    );
  }

  Future<void> refreshEvidence(int previousStep) async {
    final reference = quote?['reference'];
    await check();
    if (!mounted ||
        error != null ||
        !currentQuote ||
        quote?['reference'] != reference) {
      return;
    }
    setState(() {
      step = quote?['hasConsent'] != true
          ? 3
          : quote?['paymentVerified'] != true && previousStep > 3
          ? 4
          : previousStep;
      if (step == 5) walletSummary = widget.repo.home();
    });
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
          'Select beneficiary',
          'Amount & quote',
          'Review & consent',
          'Payment evidence',
          'Confirm transfer',
        ][step],
      ),
    ),
    bottomNavigationBar: step >= 2
        ? walletAction()
        : step == 0 && customer != null
        ? TransferActionBar(
            child: FilledButton(
              onPressed: !busy && customerReady(customer!)
                  ? () {
                      setState(() {
                        step = 1;
                        recipients = widget.repo.api.request(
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
        padding: EdgeInsets.all(step == 0 && customer != null ? 14 : 20),
        children: [
          if (busy)
            const NpayLoader()
          else if (step == 0 && customer == null)
            LinearProgressIndicator(value: (step + 1) / 6),
          SizedBox(height: step == 0 && customer != null ? 0 : 16),
          if (step == 0 && customer == null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                direct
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
          if (step > 0 &&
              quote?['stage'] != 'SIMULATION_COMPLETE' &&
              (saved == null || step > 2))
            TextButton(
              onPressed: busy
                  ? null
                  : () => setState(() {
                      step--;
                      if (step == 1 && direct) {
                        recipients = widget.repo.api.request(
                          'mobile/workspace/customers/${customer!['id']}/beneficiaries',
                        );
                      }
                      if (step < 2) {
                        review = null;
                        key = widget.repo.api.key();
                      }
                      error = null;
                    }),
              child: const Text('Previous step'),
            ),
        ],
      ),
    ),
  );
}

class _StatusBadge extends StatelessWidget {
  const _StatusBadge(this.status);
  final dynamic status;

  @override
  Widget build(BuildContext context) {
    final approved = status == 'APPROVED';
    final scheme = Theme.of(context).colorScheme;
    final color = approved ? scheme.primary : scheme.onTertiaryContainer;
    final bg = approved
        ? scheme.surfaceContainerHighest
        : scheme.tertiaryContainer;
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
    color: Theme.of(context).colorScheme.tertiaryContainer,
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                icon,
                color: Theme.of(context).colorScheme.onTertiaryContainer,
                size: 19,
              ),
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
    appBar: AppBar(
      title: Text(route == null ? 'Transfer history' : 'Transaction history'),
    ),
    body: FutureBuilder<dynamic>(
      future: repo.api.request(
        'mobile/workspace/transfers?customer=$customerId${route == null ? '' : '&currency=${route!.split('_').first}'}',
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
                  builder: (_) =>
                      _CustomerTransferHistory(repo, customerId, route: route),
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
                art: NpayArt.report,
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
