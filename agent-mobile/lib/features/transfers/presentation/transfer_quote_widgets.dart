import 'package:material_ui/material_ui.dart';

class TransferAmountSummary extends StatelessWidget {
  const TransferAmountSummary({
    super.key,
    required this.currency,
    required this.received,
    required this.rate,
    required this.fee,
    required this.debit,
    this.estimate = false,
  });
  final String currency, received, rate, fee, debit;
  final bool estimate;

  @override
  Widget build(BuildContext c) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: const Color(0xff183e32),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Recipient gets · $currency',
              style: const TextStyle(color: Colors.white),
            ),
            const SizedBox(height: 4),
            Text(
              received,
              style: Theme.of(c).textTheme.headlineSmall?.copyWith(
                color: Colors.white,
                fontWeight: FontWeight.bold,
              ),
            ),
            if (estimate)
              const Text('Estimate', style: TextStyle(color: Colors.white)),
          ],
        ),
      ),
      TransferFact('Exchange rate', rate),
      TransferFact('Service fee', fee),
      TransferFact('Total wallet debit', debit),
    ],
  );
}

class TransferFact extends StatelessWidget {
  const TransferFact(this.label, this.value, {super.key});
  final String label, value;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 5),
    child: Row(
      children: [
        Expanded(
          flex: 5,
          child: Text(
            label,
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(fontSize: 13),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          flex: 7,
          child: Text(
            value,
            textAlign: TextAlign.end,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ),
  );
}

class TransferProgress extends StatelessWidget {
  const TransferProgress({super.key, required this.step});
  final int step;

  static const labels = [
    'Customer',
    'Recipient',
    'Amount',
    'Consent',
    'Payment',
    'Confirmation',
  ];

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
