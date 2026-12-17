import 'package:flutter_bloc/flutter_bloc.dart';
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
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              minLeadingWidth: 58,
              leading: walletDeliveryLogo(context, route.wallet),
              title: Text(route.wallet),
              subtitle: Text(
                route.currency,
                semanticsLabel: 'Registered customer · ${route.currency}',
              ),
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
                        ),
                        minLeadingWidth: 58,
                        leading: deliveryMethodIcon(context, option),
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
