import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import '../agent_workspace/presentation/workspace_widgets.dart';

class ReceiptPreview extends StatelessWidget {
  const ReceiptPreview(this.record, {super.key});
  final Map<String, dynamic> record;
  @override
  Widget build(BuildContext c) {
    final receipt = record['receiptId'] as String?;
    final currency = record['receiptCurrency'] as String?;
    if (receipt == null || currency == null || record['receiptMinor'] == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Transfer acknowledgement')),
        body: const Padding(
          padding: EdgeInsets.all(20),
          child: Text('A confirmed receipt is not yet available.'),
        ),
      );
    }
    final summary = [
      'Npay · Payout receipt',
      'Receipt $receipt',
      'Transfer ${record['id']}',
      money(record['receiptMinor'], currency),
      titleCase(record['status']),
    ].join('\n');
    final android = !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
    return Scaffold(
      appBar: AppBar(
        title: Text(tr(c, 'Share receipt preview', 'معاينة مشاركة الإيصال')),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(18),
                child: SelectableText(summary),
              ),
            ),
            const SizedBox(height: 12),
            Text(
              tr(
                c,
                'Only the references, recorded amount and status above will be shared.',
                'ستتم مشاركة المراجع والمبلغ والحالة المعروضة فقط.',
              ),
            ),
            const SizedBox(height: 16),
            if (android)
              FilledButton.icon(
                icon: const Icon(Icons.share_outlined),
                label: Text(
                  tr(c, 'Share masked receipt', 'مشاركة الإيصال المخفي'),
                ),
                onPressed: () async {
                  try {
                    await const MethodChannel(
                      'npay/receipt',
                    ).invokeMethod<void>('share', {'text': summary});
                  } on PlatformException {
                    if (c.mounted) {
                      ScaffoldMessenger.of(c).showSnackBar(
                        const SnackBar(
                          content: Text(
                            'Sharing unavailable. You can copy this receipt.',
                          ),
                        ),
                      );
                    }
                  } on MissingPluginException {
                    if (c.mounted) {
                      ScaffoldMessenger.of(c).showSnackBar(
                        const SnackBar(
                          content: Text(
                            'Sharing unavailable. You can copy this receipt.',
                          ),
                        ),
                      );
                    }
                  }
                },
              ),
            OutlinedButton.icon(
              icon: const Icon(Icons.copy),
              label: Text(tr(c, 'Copy masked receipt', 'نسخ الإيصال المخفي')),
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: summary));
                if (c.mounted) {
                  ScaffoldMessenger.of(c).showSnackBar(
                    const SnackBar(content: Text('Receipt copied')),
                  );
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}
