import 'package:material_ui/material_ui.dart';
import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';
import '../data/finxplor_repository.dart';
import 'delivery_logo.dart';

class SavedBeneficiaryTile extends StatelessWidget {
  const SavedBeneficiaryTile(
    this.row, {
    super.key,
    this.option,
    this.onTap,
    this.onEdit,
    this.compact = false,
  });

  final WorkspaceRow row;
  final bool compact;
  final TransferOption? option;
  final VoidCallback? onTap, onEdit;

  @override
  Widget build(BuildContext context) {
    final wallet = switch (row['route']) {
      'BDT_BKASH' => 'bKash',
      'PHP_GCASH' => 'GCash',
      _ => null,
    };
    final delivery = option;
    final provider =
        wallet ??
        (delivery == null
            ? tr(context, 'Provider unavailable', 'المزود غير متاح')
            : deliveryBrand(delivery)?.name ?? delivery.institution);
    final name = (row['legalName'] as String?)?.trim();
    final reference = row['maskedWallet'] ?? row['maskedReference'];
    final branch = delivery?.branch ?? '';
    final providerAsTitle = compact && (name == null || name.isEmpty);
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: ListTile(
        dense: compact,
        contentPadding: EdgeInsets.symmetric(
          horizontal: 12,
          vertical: compact ? 0 : 4,
        ),
        minLeadingWidth: 68,
        leading: wallet != null
            ? walletDeliveryLogo(context, wallet)
            : delivery != null
            ? deliveryMethodIcon(context, delivery)
            : const Icon(Icons.account_balance),
        title: Text(
          providerAsTitle
              ? provider
              : name == null || name.isEmpty
              ? tr(
                  context,
                  'Recipient name unavailable',
                  'اسم المستفيد غير متاح',
                )
              : name,
        ),
        subtitle: Text(
          [
            if (!providerAsTitle) provider,
            if (branch.isNotEmpty && branch.toLowerCase() != 'anywhere') branch,
            if (reference != null) reference,
          ].join(' · '),
        ),
        trailing: onEdit != null
            ? IconButton(
                tooltip: tr(context, 'Edit beneficiary', 'تعديل المستفيد'),
                icon: const Icon(Icons.edit_outlined),
                onPressed: onEdit,
              )
            : onTap != null
            ? const Icon(Icons.chevron_right)
            : null,
        onTap: onTap,
      ),
    );
  }
}

class SavedBeneficiaryPages extends StatefulWidget {
  const SavedBeneficiaryPages({super.key, required this.tiles});
  final List<SavedBeneficiaryTile> tiles;

  @override
  State<SavedBeneficiaryPages> createState() => _SavedBeneficiaryPagesState();
}

class _SavedBeneficiaryPagesState extends State<SavedBeneficiaryPages> {
  static const pageSize = 5;
  int page = 0;
  int get lastPage =>
      widget.tiles.isEmpty ? 0 : (widget.tiles.length - 1) ~/ pageSize;

  @override
  void didUpdateWidget(SavedBeneficiaryPages oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (page > lastPage) page = lastPage;
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (lastPage > 0)
        Row(
          children: [
            Expanded(
              child: Semantics(
                liveRegion: true,
                child: Text(
                  tr(
                    context,
                    'Page ${page + 1} of ${lastPage + 1}',
                    'الصفحة ${page + 1} من ${lastPage + 1}',
                  ),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ),
            IconButton(
              tooltip: tr(context, 'Previous page', 'الصفحة السابقة'),
              icon: const Icon(Icons.chevron_left),
              onPressed: page > 0 ? () => setState(() => page--) : null,
            ),
            IconButton(
              tooltip: tr(context, 'Next page', 'الصفحة التالية'),
              icon: const Icon(Icons.chevron_right),
              onPressed: page < lastPage ? () => setState(() => page++) : null,
            ),
          ],
        ),
      ...widget.tiles.skip(page * pageSize).take(pageSize),
    ],
  );
}
