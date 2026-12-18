import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';
import '../data/finxplor_repository.dart';
import 'delivery_logo.dart';

typedef DeliveryEntry = ({TransferCountry country, TransferOption option});
typedef BeneficiaryProvider = ({String? wallet, DeliveryEntry? delivery});

class BeneficiaryProviderPicker extends StatefulWidget {
  const BeneficiaryProviderPicker(this.repo, {super.key});
  final FinxplorRepository repo;
  @override
  State<BeneficiaryProviderPicker> createState() => _PickerState();
}

class _PickerState extends State<BeneficiaryProviderPicker> {
  late var catalogue = widget.repo.deliveryOptions();

  Future<void> choose(List<DeliveryEntry> entries) async {
    final selected = entries.length == 1
        ? entries.first
        : await Navigator.push<DeliveryEntry>(
            context,
            MaterialPageRoute(builder: (_) => _BranchPicker(entries)),
          );
    if (mounted && selected != null)
      Navigator.pop(context, (wallet: null, delivery: selected));
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(title: Text(tr(c, 'Choose a provider', 'اختر مزود الخدمة'))),
    body: SafeArea(
      top: false,
      child: FutureBuilder(
        future: catalogue,
        builder: (context, snapshot) {
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              for (final (currency, wallet) in [
                ('BDT', 'bKash'),
                ('INR', null),
                ('PKR', null),
                ('PHP', 'GCash'),
              ]) ...[
                if (wallet != null)
                  _ProviderTile(
                    logo: walletDeliveryLogo(c, wallet),
                    name: wallet,
                    detail:
                        "${tr(c, 'Mobile wallet', 'محفظة إلكترونية')} · $currency",
                    onTap: () => Navigator.pop(c, (
                      wallet: currency == 'PHP' ? 'PHP_GCASH' : 'BDT_BKASH',
                      delivery: null,
                    )),
                  ),
                for (final group in _groups(snapshot.data ?? [], currency))
                  _ProviderTile(
                    logo: deliveryMethodIcon(c, group.first.option),
                    name:
                        deliveryBrand(group.first.option)?.name ??
                        group.first.option.institution,
                    detail: [
                      if (group.length > 1)
                        tr(
                          c,
                          '${group.length} branches',
                          '${group.length} فروع',
                        )
                      else
                        _methodLabel(c, group.first.option),
                      currency,
                    ].join(' · '),
                    onTap: () => choose(group),
                  ),
              ],
              if (snapshot.connectionState != ConnectionState.done)
                const NpayLoader(),
              if (snapshot.hasError)
                OutlinedButton.icon(
                  onPressed: () =>
                      setState(() => catalogue = widget.repo.deliveryOptions()),
                  icon: const Icon(Icons.refresh),
                  label: Text(
                    tr(
                      c,
                      'Retry loading delivery providers',
                      'إعادة تحميل مزودي الخدمة',
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    ),
  );

  String _methodLabel(BuildContext c, TransferOption option) {
    final brand = deliveryBrand(option)?.asset;
    if (brand == 'jazzcash' || brand == 'easypaisa') {
      return tr(c, 'Mobile wallet', 'محفظة إلكترونية');
    }
    return switch (option.method.toUpperCase()) {
      'COTC' => tr(c, 'Cash pickup', 'استلام نقدي'),
      'UPI' => tr(c, 'UPI transfer', 'تحويل UPI'),
      'BANKACCOUNT' => tr(c, 'Bank transfer', 'تحويل بنكي'),
      _ => option.method,
    };
  }

  Iterable<List<DeliveryEntry>> _groups(
    List<DeliveryEntry> entries,
    String currency,
  ) {
    final groups = <(String, String), List<DeliveryEntry>>{};
    for (final e in entries.where((e) => e.country.currency == currency)) {
      final brand = deliveryBrand(e.option);
      if (brand?.asset == 'bkash' || brand?.asset == 'gcash') continue;
      (groups[(e.option.method, brand?.asset ?? e.option.institution)] ??= [])
          .add(e);
    }
    return groups.values;
  }
}

class _ProviderTile extends StatelessWidget {
  const _ProviderTile({
    required this.logo,
    required this.name,
    required this.detail,
    required this.onTap,
  });
  final Widget logo;
  final String name, detail;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 8),
    child: ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
      minLeadingWidth: 68,
      titleAlignment: ListTileTitleAlignment.center,
      leading: SizedBox(width: 68, child: Center(child: logo)),
      title: Text(name),
      subtitle: Text(detail),
      trailing: const Icon(Icons.chevron_right),
      onTap: onTap,
    ),
  );
}

class _BranchPicker extends StatefulWidget {
  const _BranchPicker(this.entries);
  final List<DeliveryEntry> entries;
  @override
  State<_BranchPicker> createState() => _BranchPickerState();
}

class _BranchPickerState extends State<_BranchPicker> {
  String search = '';
  @override
  Widget build(BuildContext c) {
    final entries = widget.entries
        .where((e) => e.option.label.toLowerCase().contains(search))
        .toList();
    return Scaffold(
      appBar: AppBar(title: Text(tr(c, 'Choose a branch', 'اختر الفرع'))),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              decoration: InputDecoration(
                labelText: tr(c, 'Search branches', 'بحث عن فرع'),
                prefixIcon: const Icon(Icons.search),
              ),
              onChanged: (v) => setState(() => search = v.trim().toLowerCase()),
            ),
          ),
          if (entries.isEmpty)
            Text(tr(c, 'No matching branches', 'لا توجد فروع مطابقة')),
          Expanded(
            child: ListView.builder(
              itemCount: entries.length,
              itemBuilder: (c, i) {
                final e = entries[i];
                return ListTile(
                  leading: deliveryMethodIcon(c, e.option),
                  title: Text(
                    e.option.branch.trim().isEmpty ||
                            e.option.branch.trim().toLowerCase() == 'anywhere'
                        ? e.option.routeLabel
                        : e.option.branch,
                  ),
                  onTap: () => Navigator.pop(c, e),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
