import 'dart:ui' show FontFeature;
import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_icon.dart';

class _CurrencyBadge extends StatelessWidget {
  const _CurrencyBadge(this.currency);
  final String currency;

  static const flags = {
    'AED': ('ae', 'United Arab Emirates'),
    'PHP': ('ph', 'Philippines'),
    'BDT': ('bd', 'Bangladesh'),
    'INR': ('in', 'India'),
    'PKR': ('pk', 'Pakistan'),
  };

  @override
  Widget build(BuildContext context) {
    final flag = flags[currency];
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (flag != null) ...[
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: SvgPicture.asset(
              'assets/branding/flags/${flag.$1}.svg',
              width: 32,
              height: 24,
              semanticsLabel: '${flag.$2} flag',
            ),
          ),
          const SizedBox(width: 8),
        ],
        Text(
          currency,
          style: Theme.of(
            context,
          ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
        ),
      ],
    );
  }
}

class _AmountRow extends StatelessWidget {
  const _AmountRow({
    required this.label,
    required this.currency,
    required this.amount,
  });
  final String label, currency;
  final Widget amount;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
        ),
        const SizedBox(height: 4),
        Row(
          children: [
            _CurrencyBadge(currency),
            const SizedBox(width: 16),
            Expanded(
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 44),
                child: amount,
              ),
            ),
          ],
        ),
      ],
    ),
  );
}

TextStyle? _amountStyle(BuildContext context) =>
    Theme.of(context).textTheme.headlineSmall?.copyWith(
      fontWeight: FontWeight.w700,
      fontFeatures: const [FontFeature.tabularFigures()],
    );

const _corner = Radius.circular(20);

class TransferSendCard extends StatelessWidget {
  const TransferSendCard({
    super.key,
    required this.controller,
    required this.onChanged,
    this.enabled = true,
    this.readOnly = false,
  });
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final bool enabled, readOnly;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.surface,
        border: Border(
          top: BorderSide(color: colors.outlineVariant),
          left: BorderSide(color: colors.outlineVariant),
          right: BorderSide(color: colors.outlineVariant),
        ),
        borderRadius: const BorderRadius.vertical(top: _corner),
      ),
      child: _AmountRow(
        label: 'You send',
        currency: 'AED',
        amount: Semantics(
          label: 'You send (AED)',
          child: TextField(
            controller: controller,
            enabled: enabled,
            readOnly: readOnly,
            onChanged: onChanged,
            textAlign: TextAlign.end,
            style: _amountStyle(context),
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              hintText: '0.00',
              filled: false,
              isDense: true,
              contentPadding: const EdgeInsets.symmetric(vertical: 6),
              enabledBorder: UnderlineInputBorder(
                borderSide: BorderSide(color: colors.outlineVariant),
              ),
              focusedBorder: UnderlineInputBorder(
                borderSide: BorderSide(color: colors.primary, width: 2),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class TransferAmountSummary extends StatelessWidget {
  const TransferAmountSummary({
    super.key,
    required this.currency,
    required this.received,
    required this.rate,
    required this.fee,
    required this.debit,
    this.estimate = false,
    this.standalone = false,
  });
  final String currency, received, rate, fee, debit;
  final bool estimate, standalone;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context), colors = theme.colorScheme;
    final edge = BorderSide(color: colors.outlineVariant);
    final radius = standalone
        ? const BorderRadius.all(_corner)
        : const BorderRadius.vertical(bottom: _corner);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: radius,
          ),
          foregroundDecoration: BoxDecoration(
            borderRadius: radius,
            border: Border(
              top: standalone ? edge : BorderSide.none,
              left: edge,
              right: edge,
              bottom: edge,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 4,
                ),
                child: Stack(
                  alignment: AlignmentDirectional.centerEnd,
                  children: [
                    Positioned.fill(
                      child: Center(
                        child: Divider(color: colors.outlineVariant),
                      ),
                    ),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        color: colors.secondaryContainer,
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 5,
                        ),
                        child: Text(
                          rate,
                          style: theme.textTheme.labelMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                            color: colors.onSecondaryContainer,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              _AmountRow(
                label: estimate
                    ? 'Recipient gets · Estimate'
                    : 'Recipient gets',
                currency: currency,
                amount: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: AlignmentDirectional.centerEnd,
                  child: Text(
                    received.startsWith('$currency ')
                        ? received.substring(currency.length + 1)
                        : received,
                    style: _amountStyle(
                      context,
                    )?.copyWith(color: colors.primary),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _WalletDebitCard(debit: debit, fee: fee),
      ],
    );
  }
}

class _WalletDebitCard extends StatelessWidget {
  const _WalletDebitCard({required this.debit, required this.fee});
  final String debit, fee;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
      decoration: BoxDecoration(
        color: colors.surfaceContainerHighest,
        border: Border.all(color: colors.outlineVariant),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: MergeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Total wallet debit',
                        style: theme.textTheme.labelLarge?.copyWith(
                          color: colors.onSurfaceVariant,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        debit,
                        style: theme.textTheme.headlineSmall?.copyWith(
                          color: colors.onSurface,
                          fontWeight: FontWeight.w800,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              const NpayIcon(NpayArt.agentWallet, size: 40),
            ],
          ),
          Divider(height: 18, color: colors.outlineVariant),
          MergeSemantics(
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    'Service fee',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    fee,
                    textAlign: TextAlign.end,
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: colors.onSurface,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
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

class TransferPaymentSummary extends StatelessWidget {
  const TransferPaymentSummary({
    super.key,
    required this.amount,
    required this.recorded,
    required this.simulated,
    required this.current,
  });
  final String amount;
  final bool recorded, simulated, current;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Card.outlined(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              current ? 'Total payable' : 'Previous quote total',
              style: theme.textTheme.labelLarge,
            ),
            Text(
              amount,
              style: theme.textTheme.headlineMedium?.copyWith(
                fontWeight: FontWeight.w800,
              ),
            ),
            const Divider(height: 28),
            Row(
              children: [
                Icon(
                  !current
                      ? Icons.update
                      : recorded
                      ? Icons.check_circle_outline
                      : Icons.schedule,
                  color: colors.primary,
                  size: 20,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    !current
                        ? 'Quote needs refreshing'
                        : simulated
                        ? (recorded
                              ? 'Simulation recorded'
                              : 'Awaiting simulated payment')
                        : recorded
                        ? 'Payment verified'
                        : 'Awaiting payment verification',
                    style: theme.textTheme.titleSmall,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class TransferConsentReceipt extends StatelessWidget {
  const TransferConsentReceipt({
    super.key,
    required this.recipientName,
    required this.delivery,
    required this.sender,
    required this.received,
    required this.sent,
    required this.fee,
    required this.debit,
    required this.rate,
    required this.current,
  });

  final String recipientName,
      delivery,
      sender,
      received,
      sent,
      fee,
      debit,
      rate;
  final bool current;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: colors.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ColoredBox(
            color: colors.primaryContainer,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    current
                        ? 'Recipient gets'
                        : 'Recipient gets · Previous quote',
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: colors.onPrimaryContainer,
                    ),
                  ),
                  Text(
                    received,
                    style: theme.textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                      color: colors.onPrimaryContainer,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    recipientName,
                    style: theme.textTheme.titleMedium?.copyWith(
                      color: colors.onPrimaryContainer,
                    ),
                  ),
                  Text(
                    delivery,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: colors.onPrimaryContainer,
                    ),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Sender',
                  style: theme.textTheme.labelMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
                ),
                Text(sender, style: theme.textTheme.titleSmall),
                const Divider(height: 20),
                TransferFact('Send amount', sent),
                TransferFact('Service fee', fee),
                TransferFact('Exchange rate', rate),
                const Divider(height: 16),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  spacing: 12,
                  children: [
                    Text(
                      'Total wallet debit',
                      style: theme.textTheme.titleSmall,
                    ),
                    Text(
                      debit,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class TransferConfirmationSummary extends StatelessWidget {
  const TransferConfirmationSummary({
    super.key,
    required this.received,
    required this.recipient,
    required this.debit,
  });
  final String received, recipient, debit;
  @override
  Widget build(BuildContext context) => Card.outlined(
    margin: EdgeInsets.zero,
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Recipient gets', style: Theme.of(context).textTheme.labelLarge),
          Text(
            received,
            style: Theme.of(
              context,
            ).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 4),
          Text(recipient),
          const Divider(height: 24),
          TransferFact('Total wallet debit', debit),
        ],
      ),
    ),
  );
}
