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
import 'delivery_logo.dart';

class CountryPage extends StatelessWidget {
  const CountryPage({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Send money')),
    body: FormBody(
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
                    api: context.read<AccountRepository>().api,
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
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
    if (name == 'GCash') {
      return SvgPicture.asset(
        'assets/branding/payment-providers/gcash.svg',
        width: 78,
        height: 24,
        semanticsLabel: 'GCash',
      );
    }
    final color = switch (name) {
      'bKash' => const Color(0xffe2136e),
      _ => const Color(0xff17664f),
    };
    final logo = switch (name) {
      'bKash' => Image.asset(
        'assets/branding/payment-providers/bkash.webp',
        width: 54,
        height: 30,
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
  const _CountryOptionsPage({required this.country, required this.api});

  final _Destination country;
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
          child: FinxplorPage(initialOptionId: selectedOptionId),
        ),
      ),
    );
  }

  Widget methodIcon(TransferOption option) {
    final logo = deliveryLogo(option);
    if (logo != null) return logo;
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
              contentPadding: EdgeInsets.symmetric(
                horizontal: 16,
                vertical: route == WalletRoute.philippines ? 0 : 8,
              ),
              leading: route == WalletRoute.philippines
                  ? null
                  : _ProviderMark(route.wallet),
              title: route == WalletRoute.philippines
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const _ProviderMark('GCash'),
                        const SizedBox(height: 4),
                        Text(
                          'Registered customer · PHP',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    )
                  : const Text('Send for a registered customer'),
              subtitle: route == WalletRoute.philippines
                  ? null
                  : Text('${route.wallet} · ${route.currency}'),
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
              // The country picker shows institutions; branch-specific routes
              // remain available in the subsequent transfer form.
              final seen = <(String, String)>{};
              final deliveryChoices = methods
                  .where(
                    (option) => seen.add((
                      option.method.trim().toLowerCase(),
                      option.institution.trim().toLowerCase(),
                    )),
                  )
                  .toList();
              return Column(
                spacing: 16,
                children: [
                  for (final option in deliveryChoices)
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
