import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:material_ui/material_ui.dart';
import '../../../core/api.dart';
import '../bloc/agent_rate_cubit.dart';
import '../data/finxplor_repository.dart';

class AedAgentRate extends StatelessWidget {
  const AedAgentRate(
    this.api,
    this.currency, {
    this.showCalculator = false,
    super.key,
  });
  final NpayApi api;
  final String currency;
  final bool showCalculator;

  @override
  Widget build(BuildContext context) => BlocProvider(
    key: ValueKey(currency),
    create: (_) =>
        AgentRateCubit(FinxplorRepository(api), currency, baseCurrency: 'AED'),
    child: BlocBuilder<AgentRateCubit, AgentRateState>(
      builder: (context, state) {
        final price = state.rate;
        if (price == null || !price.expiresAt.isAfter(DateTime.now())) {
          return Text(
            state.failed
                ? 'AED rate unavailable'
                : state.ready
                ? 'No current AED/$currency rate published'
                : 'Loading AED rate…',
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Indicative rate · 1 AED = ${price.rate} $currency'),
            if (showCalculator)
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                title: const Text('Estimate in AED'),
                children: [_RateCalculator(price, currency)],
              ),
          ],
        );
      },
    ),
  );
}

class _RateCalculator extends StatefulWidget {
  const _RateCalculator(this.price, this.currency);
  final PublishedRate price;
  final String currency;
  @override
  State<_RateCalculator> createState() => _RateCalculatorState();
}

class _RateCalculatorState extends State<_RateCalculator> {
  String input = '';
  @override
  Widget build(BuildContext context) {
    final minor = aedMinorUnits(input);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(
            labelText: 'Amount in AED',
            errorText: input.isNotEmpty && minor == null
                ? 'Enter a positive AED amount with up to two decimal places.'
                : null,
          ),
          onChanged: (value) => setState(() => input = value),
        ),
        if (minor != null)
          Text(
            'Estimated receipt · ${displayMoney({'currency': widget.currency, 'amountMinor': widget.price.estimateMinor(BigInt.parse(minor)).toString()})}',
          ),
      ],
    );
  }
}
