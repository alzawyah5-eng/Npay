import 'package:material_ui/material_ui.dart';
import '../../../shared/date_wheel_picker.dart';
import 'workspace_widgets.dart';

class TransferFilters extends StatefulWidget {
  const TransferFilters(this.initial, {super.key});
  final Map<String, String> initial;
  @override
  State<TransferFilters> createState() => _FiltersState();
}

class _FiltersState extends State<TransferFilters> {
  late final fields = Map<String, String>.of(widget.initial);
  String? error;
  void set(String key, String value) => setState(() {
    if (value.isEmpty) {
      fields.remove(key);
    } else {
      fields[key] = value;
    }
  });
  @override
  Widget build(BuildContext c) => AlertDialog(
    title: Text(tr(c, 'Transfer filters', 'تصفية التحويلات')),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final group in {
            'status': [
              'PAYMENT_VERIFIED',
              'RESERVED',
              'SUBMITTING',
              'PROVIDER_PENDING',
              'OUTCOME_UNKNOWN',
              'COMPLETED',
              'DEFINITELY_FAILED',
              'RETURNED',
              'REFUNDED',
            ],
            'currency': ['BDT', 'PHP', 'PKR', 'INR'],
          }.entries)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: DropdownButtonFormField<String>(
                initialValue: fields[group.key] ?? '',
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: group.key == 'currency'
                      ? tr(c, 'Destination route', 'مسار الوجهة')
                      : titleCase(group.key),
                ),
                items: [
                  DropdownMenuItem(
                    value: '',
                    child: Text(tr(c, 'All', 'الكل')),
                  ),
                  for (final v in group.value)
                    DropdownMenuItem(
                      value: v,
                      child: Text(
                        group.key == 'status'
                            ? v == 'OUTCOME_UNKNOWN'
                                  ? tr(
                                      c,
                                      'Status uncertain',
                                      'الحالة غير مؤكدة',
                                    )
                                  : titleCase(v)
                            : switch (v) {
                                'BDT' => tr(
                                  c,
                                  'Bangladesh · bKash',
                                  'بنغلاديش · bKash',
                                ),
                                'PHP' => tr(
                                  c,
                                  'Philippines · GCash',
                                  'الفلبين · GCash',
                                ),
                                'PKR' => tr(
                                  c,
                                  'Pakistan · Bank transfer',
                                  'باكستان · تحويل بنكي',
                                ),
                                'INR' => tr(
                                  c,
                                  'India · Bank transfer / UPI',
                                  'الهند · تحويل بنكي / UPI',
                                ),
                                _ => v,
                              },
                      ),
                    ),
                ],
                onChanged: (v) => set(group.key, v ?? ''),
              ),
            ),
          TextFormField(
            initialValue: fields['customer'],
            decoration: InputDecoration(
              labelText: tr(c, 'Customer reference', 'مرجع العميل'),
              errorText: error,
            ),
            onChanged: (v) => set('customer', v.trim()),
          ),
          TextButton.icon(
            icon: const Icon(Icons.calendar_today),
            label: Text(
              fields['since']?.substring(0, 10) ??
                  tr(c, 'From date (UTC)', 'من تاريخ (UTC)'),
            ),
            onPressed: () async {
              final date = await showNpayDateWheel(
                c,
                title: tr(c, 'From', 'من'),
                firstDate: DateTime(2000),
                lastDate: DateTime.now(),
                initialDate:
                    DateTime.tryParse(fields['since'] ?? '') ?? DateTime.now(),
                cancelLabel: tr(c, 'Cancel', 'إلغاء'),
                doneLabel: tr(c, 'Done', 'تم'),
              );
              if (date != null && mounted) {
                set(
                  'since',
                  '${date.toIso8601String().substring(0, 10)}T00:00:00Z',
                );
              }
            },
          ),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(c, <String, String>{}),
        child: Text(tr(c, 'Clear', 'مسح')),
      ),
      FilledButton(
        onPressed: () {
          if (fields.containsKey('customer') &&
              !RegExp(
                r'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',
                caseSensitive: false,
              ).hasMatch(fields['customer']!)) {
            setState(
              () => error = tr(
                c,
                'Enter the Npay customer UUID',
                'أدخل مرجع العميل الصحيح',
              ),
            );
            return;
          }
          Navigator.pop(c, fields);
        },
        child: Text(tr(c, 'Apply', 'تطبيق')),
      ),
    ],
  );
}
