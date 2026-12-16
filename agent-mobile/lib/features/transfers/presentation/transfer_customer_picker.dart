import '../../../shared/npay_icon.dart';
import 'package:material_ui/material_ui.dart';

import '../../agent_workspace/data/agent_workspace_repository.dart';
import '../../agent_workspace/presentation/customer_registration.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';

class TransferCustomerPicker extends StatefulWidget {
  const TransferCustomerPicker(
    this.repo,
    this.rowBuilder, {
    super.key,
    required this.empty,
  });

  final AgentWorkspaceRepository repo;
  final Widget Function(BuildContext, WorkspaceRow) rowBuilder;
  final String empty;

  @override
  State<TransferCustomerPicker> createState() => _TransferCustomerPickerState();
}

class _TransferCustomerPickerState extends State<TransferCustomerPicker> {
  int directoryVersion = 0;

  void addCustomer() {
    Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (_) => CustomerRegistration(
          widget.repo,
          onSubmitted: () {
            if (mounted) setState(() => directoryVersion++);
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return RecordList(
      widget.repo,
      'customers',
      widget.rowBuilder,
      key: ValueKey(directoryVersion),
      empty: widget.empty,
      search: true,
      searchHeader: Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: FilledButton.icon(
          onPressed: addCustomer,
          icon: const NpayIcon(NpayArt.addCustomer, size: 26),
          label: Text(tr(context, 'Add customer', 'إضافة عميل')),
        ),
      ),
    );
  }
}
