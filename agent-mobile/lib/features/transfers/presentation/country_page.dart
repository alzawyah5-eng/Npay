import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'customer_wallet_transfer.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/api.dart';
import '../../../shared/form_body.dart';
import '../bloc/transfer_cubit.dart';
import '../../accounts/data/account_repository.dart';
import '../bloc/finxplor_cubit.dart';
import '../data/finxplor_repository.dart';
import 'finxplor_page.dart';
import 'practice_transfer_page.dart';
import '../bloc/practice_transfer_cubit.dart';

class CountryPage extends StatelessWidget {
  const CountryPage({super.key});
  @override
  Widget build(BuildContext context) =>
      BlocBuilder<TransferCubit, TransferDraft>(
        buildWhen: (old, current) => old.step != current.step,
        builder: (context, draft) {
          final cubit = context.read<TransferCubit>();
          final canLeave =
              draft.step == TransferStep.country ||
              draft.step == TransferStep.status;
          return PopScope<void>(
            canPop: canLeave,
            onPopInvokedWithResult: (popped, _) {
              if (!popped && !canLeave) cubit.back();
            },
            child: Scaffold(
              appBar: AppBar(
                title: const Text('Send money'),
                leading: BackButton(
                  onPressed: () =>
                      canLeave ? Navigator.pop(context) : cubit.back(),
                ),
              ),
              bottomNavigationBar: draft.step == TransferStep.review
                  ? SafeArea(
                      top: false,
                      minimum: const EdgeInsets.fromLTRB(24, 8, 24, 16),
                      child: Align(
                        heightFactor: 1,
                        child: SizedBox(
                          width: 472,
                          child: FilledButton(
                            onPressed: cubit.next,
                            child: const Text('Keep draft'),
                          ),
                        ),
                      ),
                    )
                  : null,
              body: switch (draft.step) {
                TransferStep.country => FormBody(
                  children: [
                    Text(
                      'Choose a country',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    for (final country in _Destinations.all)
                      Card(
                        child: ListTile(
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 16,
                            vertical: 8,
                          ),
                          leading: _CountryFlag(country.flag),
                          title: Text(country.name),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => Navigator.push(
                            context,
                            MaterialPageRoute<void>(
                              builder: (_) => _CountryOptionsPage(
                                country: country,
                                practiceWallet: cubit.practiceWallet,
                                api: context.read<AccountRepository>().api,
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                TransferStep.sender ||
                TransferStep.recipient ||
                TransferStep.amount => _DetailsForm(
                  key: ValueKey(draft.step),
                  draft: draft,
                ),
                TransferStep.review => _Review(draft),
                TransferStep.status => _Status(draft),
              },
            ),
          );
        },
      );
}

class _Destination {
  const _Destination({
    required this.name,
    required this.countryCode,
    required this.currency,
    this.finxplorCountry,
    this.walletRoute,
  });

  final String name, countryCode, currency;
  final TransferCountry? finxplorCountry;
  final WalletRoute? walletRoute;

  String get flag {
    final first = countryCode.codeUnitAt(0) - 0x41 + 0x1f1e6;
    final second = countryCode.codeUnitAt(1) - 0x41 + 0x1f1e6;
    return String.fromCharCodes([first, second]);
  }
}

class _Destinations {
  static const all = <_Destination>[
    _Destination(
      name: 'Bangladesh',
      countryCode: 'BD',
      currency: 'BDT',
      finxplorCountry: TransferCountry.bangladesh,
      walletRoute: WalletRoute.bangladesh,
    ),
    _Destination(
      name: 'Pakistan',
      countryCode: 'PK',
      currency: 'PKR',
      finxplorCountry: TransferCountry.pakistan,
    ),
    _Destination(
      name: 'India',
      countryCode: 'IN',
      currency: 'INR',
      finxplorCountry: TransferCountry.india,
    ),
    _Destination(
      name: 'Philippines',
      countryCode: 'PH',
      currency: 'PHP',
      walletRoute: WalletRoute.philippines,
    ),
  ];
}

class _CountryFlag extends StatelessWidget {
  const _CountryFlag(this.value);
  final String value;

  @override
  Widget build(BuildContext context) => Text(
    value,
    style: const TextStyle(fontSize: 30),
    semanticsLabel: 'Country flag',
  );
}

class _ProviderMark extends StatelessWidget {
  const _ProviderMark(this.name);
  final String name;

  @override
  Widget build(BuildContext context) {
    final color = switch (name) {
      'bKash' => const Color(0xffe2136e),
      'GCash' => const Color(0xff1972f9),
      _ => const Color(0xff17664f),
    };
    final logo = switch (name) {
      'bKash' => Image.asset(
        'assets/branding/payment-providers/bkash.webp',
        width: 54,
        height: 30,
        fit: BoxFit.contain,
      ),
      'GCash' => SvgPicture.asset(
        'assets/branding/payment-providers/gcash.svg',
        width: 68,
        height: 28,
        fit: BoxFit.contain,
      ),
      _ => Icon(Icons.account_balance_wallet_outlined, size: 18, color: color),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .09),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          logo,
          const SizedBox(width: 5),
          Text(
            name,
            style: TextStyle(
              color: color,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}

class _CountryOptionsPage extends StatefulWidget {
  const _CountryOptionsPage({
    required this.country,
    required this.practiceWallet,
    required this.api,
  });

  final _Destination country;
  final PracticeWallet practiceWallet;
  final NpayApi api;

  @override
  State<_CountryOptionsPage> createState() => _CountryOptionsPageState();
}

class _CountryOptionsPageState extends State<_CountryOptionsPage> {
  late Future<List<TransferOption>> options;
  String? selectedOptionId;

  @override
  void initState() {
    super.initState();
    final destination = widget.country.finxplorCountry;
    options = destination == null
        ? Future.value(const <TransferOption>[])
        : FinxplorRepository(widget.api).options(destination);
  }

  void openFinxplor(BuildContext context, TransferCountry destination) {
    final repo = FinxplorRepository(widget.api);
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => BlocProvider(
          create: (_) => FinxplorCubit(repo, destination)..load(),
          child: FinxplorPage(
            practiceWallet: widget.practiceWallet,
            initialOptionId: selectedOptionId,
          ),
        ),
      ),
    );
  }

  Widget methodIcon(TransferOption option) {
    final brand = '${option.method} ${option.institution}'.toLowerCase();
    if (brand.contains('bkash')) return const _ProviderMark('bKash');
    if (brand.contains('gcash')) return const _ProviderMark('GCash');
    final value = option.method.toLowerCase();
    final icon = value.contains('upi')
        ? Icons.qr_code_2
        : value.contains('cash') || value.contains('cotc')
        ? Icons.payments_outlined
        : value.contains('wallet')
        ? Icons.account_balance_wallet_outlined
        : Icons.account_balance_outlined;
    return CircleAvatar(
      backgroundColor: const Color(0xffeaf2ed),
      child: Icon(icon, color: const Color(0xff17664f)),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text('${widget.country.flag}  ${widget.country.name}'),
    ),
    body: FormBody(
      children: [
        Text(
          'Choose a delivery option',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        if (widget.country.walletRoute case final route?)
          Card(
            child: ListTile(
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 8,
              ),
              leading: _ProviderMark(route.wallet),
              title: const Text('Send for a registered customer'),
              subtitle: Text('${route.wallet} · ${route.currency}'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => CustomerWalletTransfer(
                    AgentWorkspaceRepository(widget.api),
                    route: route == WalletRoute.philippines
                        ? 'PHP_GCASH'
                        : 'BDT_BKASH',
                    directToRecipient: true,
                  ),
                ),
              ),
            ),
          ),
        if (widget.country.finxplorCountry case final destination?)
          FutureBuilder<List<TransferOption>>(
            future: options,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const Padding(
                  padding: EdgeInsets.all(20),
                  child: Center(child: CircularProgressIndicator()),
                );
              }
              if (snapshot.hasError) {
                return Card(
                  child: ListTile(
                    leading: const Icon(Icons.error_outline),
                    title: const Text('Delivery options unavailable'),
                    subtitle: const Text('Check the connection and try again.'),
                    trailing: IconButton(
                      tooltip: 'Retry delivery options',
                      onPressed: () => setState(() {
                        options = FinxplorRepository(
                          widget.api,
                        ).options(destination);
                      }),
                      icon: const Icon(Icons.refresh),
                    ),
                  ),
                );
              }
              final methods = snapshot.data ?? const <TransferOption>[];
              if (methods.isEmpty) {
                return const Card(
                  child: ListTile(
                    leading: Icon(Icons.info_outline),
                    title: Text('No delivery options available'),
                    subtitle: Text(
                      'The provider has not published a route for this country.',
                    ),
                  ),
                );
              }
              return Column(
                children: [
                  for (final option in methods)
                    Card(
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 8,
                        ),
                        leading: methodIcon(option),
                        title: Text(
                          option.method == 'BankAccount'
                              ? 'Bank account'
                              : option.method,
                        ),
                        subtitle: Text(
                          option.institution.isEmpty
                              ? '${widget.country.currency} · Finxplor'
                              : '${widget.country.currency} · ${option.institution}',
                        ),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () {
                          selectedOptionId = option.id;
                          openFinxplor(context, destination);
                        },
                      ),
                    ),
                ],
              );
            },
          ),
      ],
    ),
  );
}

class _DetailsForm extends StatefulWidget {
  const _DetailsForm({super.key, required this.draft});
  final TransferDraft draft;
  @override
  State<_DetailsForm> createState() => _DetailsFormState();
}

class _DetailsFormState extends State<_DetailsForm> {
  final form = GlobalKey<FormState>();
  String? requiredText(String? value) =>
      (value ?? '').trim().isEmpty ? 'This field is required.' : null;

  @override
  Widget build(BuildContext context) {
    final draft = widget.draft, cubit = context.read<TransferCubit>();
    final route = draft.route!;
    late final String title;
    late final List<Widget> fields;
    switch (draft.step) {
      case TransferStep.sender:
        title = 'Sender details';
        fields = [
          TextFormField(
            initialValue: draft.sender,
            decoration: const InputDecoration(labelText: 'Sender full name'),
            textCapitalization: TextCapitalization.words,
            textInputAction: TextInputAction.next,
            maxLength: 120,
            validator: requiredText,
            onChanged: (v) => cubit.sender(name: v),
          ),
          TextFormField(
            initialValue: draft.customerId,
            decoration: const InputDecoration(
              labelText: 'Npay customer ID or UIN',
              helperText: 'Use the reference for the registered sender.',
            ),
            autocorrect: false,
            maxLength: 64,
            validator: requiredText,
            onChanged: (v) => cubit.sender(id: v),
          ),
        ];
      case TransferStep.recipient:
        title = 'Recipient details';
        fields = [
          TextFormField(
            initialValue: draft.recipient,
            decoration: const InputDecoration(labelText: 'Recipient full name'),
            textCapitalization: TextCapitalization.words,
            textInputAction: TextInputAction.next,
            maxLength: 120,
            validator: requiredText,
            onChanged: (v) => cubit.recipient(name: v),
          ),
          TextFormField(
            initialValue: draft.wallet,
            decoration: InputDecoration(
              labelText: '${route.wallet} wallet number',
              helperText:
                  'Use ${route.localExample} or the ${route.dialCode} format.',
            ),
            keyboardType: TextInputType.phone,
            maxLength: 25,
            validator: (v) => route.walletNumber(v ?? '') == null
                ? 'Enter a valid ${route.wallet} mobile number.'
                : null,
            onChanged: (v) => cubit.recipient(wallet: v),
          ),
        ];
      case TransferStep.amount:
        title = 'Transfer amount';
        fields = [
          TextFormField(
            initialValue: draft.amount,
            decoration: const InputDecoration(
              labelText: 'Send amount',
              prefixText: 'AED ',
            ),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            textInputAction: TextInputAction.next,
            validator: (v) => aedMinorUnits(v ?? '') == null
                ? 'Enter a positive AED amount with up to two decimal places.'
                : null,
            onChanged: (v) => cubit.amount(value: v),
          ),
          TextFormField(
            initialValue: draft.paymentRef,
            decoration: const InputDecoration(
              labelText: 'Payment reference (optional)',
              helperText: 'Enter an existing payment reference, if available.',
            ),
            maxLength: 64,
            autocorrect: false,
            onChanged: (v) => cubit.amount(paymentRef: v),
          ),
          Text(
            'The recipient uses ${route.currency}. A transfer quote is required for the exchange rate, fee and recipient amount.',
          ),
        ];
      default:
        throw StateError('Expected a transfer details step.');
    }
    return FormBody(
      children: [
        _Heading(draft, title),
        if (draft.step == TransferStep.sender)
          FilledButton.icon(
            icon: const Icon(Icons.people_outline),
            label: const Text('Choose a registered sender'),
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute<void>(
                builder: (_) => CustomerWalletTransfer(
                  AgentWorkspaceRepository(
                    context.read<AccountRepository>().api,
                  ),
                  route: route == WalletRoute.philippines
                      ? 'PHP_GCASH'
                      : 'BDT_BKASH',
                ),
              ),
            ),
          ),
        if (draft.step == TransferStep.sender)
          PracticeButton(
            route == WalletRoute.philippines
                ? PracticeRoute.philippines
                : PracticeRoute.bkash,
            cubit.practiceWallet,
          ),
        Form(
          key: form,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final field in fields)
                Padding(
                  padding: const EdgeInsets.only(bottom: 16),
                  child: field,
                ),
              FilledButton(
                onPressed: () {
                  if (!form.currentState!.validate()) return;
                  FocusScope.of(context).unfocus();
                  cubit.next();
                },
                child: Text(
                  draft.step == TransferStep.amount
                      ? 'Review details'
                      : 'Continue',
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.draft, this.title);
  final TransferDraft draft;
  final String title;
  @override
  Widget build(BuildContext context) {
    final route = draft.route!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Step ${draft.step.index + 1} of 5 · ${route.country} · ${route.wallet}',
          style: Theme.of(context).textTheme.labelLarge,
        ),
        const SizedBox(height: 8),
        Text(title, style: Theme.of(context).textTheme.headlineSmall),
      ],
    );
  }
}

class _Review extends StatelessWidget {
  const _Review(this.draft);
  final TransferDraft draft;
  @override
  Widget build(BuildContext context) {
    final route = draft.route!;
    return FormBody(
      children: [
        _Heading(draft, 'Review transfer'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Text(
              draft.formattedAmount,
              style: Theme.of(context).textTheme.headlineMedium,
            ),
          ),
        ),
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Sender'),
          subtitle: Text('${draft.sender.trim()}\n${draft.customerId.trim()}'),
        ),
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('Recipient · ${route.wallet}'),
          subtitle: Text('${draft.recipient.trim()}\n${draft.wallet}'),
        ),
        if (draft.paymentRef.trim().isNotEmpty)
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Payment reference · unverified'),
            subtitle: Text(draft.paymentRef.trim()),
          ),
        Text(
          'Quote unavailable',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        Text(
          'The exchange rate, fee, total to collect and amount in ${route.currency} are pending. Customer acceptance and payout require a verified quote.',
        ),
      ],
    );
  }
}

class _Status extends StatelessWidget {
  const _Status(this.draft);
  final TransferDraft draft;
  @override
  Widget build(BuildContext context) {
    final cubit = context.read<TransferCubit>(), route = draft.route!;
    return FormBody(
      children: [
        Text(
          'Transfer status',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        Card(
          child: ListTile(
            leading: const Icon(Icons.edit_note),
            title: const Text('Draft · not submitted'),
            subtitle: Text(
              '${draft.formattedAmount} to ${draft.recipient.trim()}\n${route.wallet} · ending ${draft.wallet.substring(draft.wallet.length - 4)}',
            ),
          ),
        ),
        const Text(
          'This draft is available from Send money until you sign out or restart the app.',
        ),
        const ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(Icons.schedule),
          title: Text('Awaiting a verified quote'),
          subtitle: Text(
            'Customer verification, quote acceptance and payment verification are required before submission.',
          ),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back to home'),
        ),
        OutlinedButton(
          onPressed: cubit.back,
          child: const Text('Review draft'),
        ),
        TextButton(
          onPressed: cubit.startNew,
          child: const Text('Start a new transfer'),
        ),
      ],
    );
  }
}
