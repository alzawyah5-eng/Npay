import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';

/// This navigator owns only the example scenarios. It has no API or session.
class AgentGuide extends StatefulWidget {
  const AgentGuide({super.key, this.start});
  final String? start;
  @override
  State<AgentGuide> createState() => _AgentGuideState();
}

typedef Example = Map<String, dynamic>;

class _AgentGuideState extends State<AgentGuide> {
  AssetBundle? bundle;
  late Future<Map<String, dynamic>> catalog;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final assets = DefaultAssetBundle.of(context);
    if (identical(bundle, assets)) return;
    bundle = assets;
    catalog = assets
        .loadString('assets/design/agent_practice.json')
        .then((s) => Map<String, dynamic>.from(jsonDecode(s)));
  }

  late final List<String> path = [if (widget.start != null) widget.start!];
  String filter = '';
  String? group;
  final Map<String, String> searches = {};
  final ScrollController scroll = ScrollController();
  @override
  void dispose() {
    scroll.dispose();
    super.dispose();
  }

  void change(VoidCallback fn) {
    setState(fn);
    if (scroll.hasClients) scroll.jumpTo(0);
  }

  void back() {
    if (path.isEmpty) {
      Navigator.pop(context);
      return;
    }
    change(() => path.removeLast());
  }

  void visit(String id) {
    if (path.lastOrNull == id) return;
    change(() => path.add(id));
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: path.isEmpty,
    onPopInvokedWithResult: (popped, _) {
      if (!popped) back();
    },
    child: Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: back),
        title: const Text('Guided practice'),
        actions: [
          if (path.isNotEmpty)
            IconButton(
              tooltip: 'All practice scenarios',
              icon: const Icon(Icons.view_list_outlined),
              onPressed: () => change(path.clear),
            ),
        ],
      ),
      body: FutureBuilder(
        future: catalog,
        builder: (c, s) {
          if (s.hasError) {
            return const Center(
              child: Text(
                'The bundled practice scenarios could not be opened.',
              ),
            );
          }
          if (!s.hasData) {
            return const NpayLoader();
          }
          final all = s.data!;
          if (path.isEmpty) {
            final matches = all.entries
                .where(
                  (e) =>
                      (group == null || e.value['group'] == group) &&
                      ('${e.value['title']} ${e.value['subtitle']} ${e.key}')
                          .toLowerCase()
                          .contains(filter.toLowerCase()),
                )
                .toList();
            final groups = all.values.map((e) => e['group'] as String).toSet();
            return ListView(
              controller: scroll,
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 32),
              children: [
                Text(
                  'Practice the agent workflows',
                  style: Theme.of(c).textTheme.headlineMedium,
                ),
                const SizedBox(height: 8),
                const Text(
                  'Explore with example identities and funds. Everything here stays on this screen and resets when you exit.',
                ),
                const SizedBox(height: 16),
                TextField(
                  decoration: const InputDecoration(
                    labelText: 'Find a scenario',
                    prefixIcon: Icon(Icons.search),
                  ),
                  onChanged: (v) => setState(() => filter = v),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: group ?? '',
                  decoration: const InputDecoration(labelText: 'Workflow'),
                  items: [
                    const DropdownMenuItem(
                      value: '',
                      child: Text('All workflows'),
                    ),
                    for (final g in groups)
                      DropdownMenuItem(value: g, child: Text(g)),
                  ],
                  onChanged: (v) => setState(() => group = v == '' ? null : v),
                ),
                const SizedBox(height: 12),
                if (matches.isEmpty) const Text('No matching scenarios.'),
                for (final e in matches)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(e.value['title']),
                    subtitle: Text(e.value['subtitle']),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => visit(e.key),
                  ),
              ],
            );
          }
          final id = path.last, page = all[id] as Example;
          final content = List<Example>.from(page['content']);
          final navigation = content
              .where(
                (p) =>
                    p['kind'] == 'action' &&
                    const [
                      'Home',
                      'Customers',
                      'Transfers',
                      'Wallet',
                      'Profile',
                    ].contains(p['label']),
              )
              .toList();
          final textQuery = searches[id]?.trim().toLowerCase() ?? '';
          return ListView(
            controller: scroll,
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 36),
            children: [
              Text(page['title'], style: Theme.of(c).textTheme.headlineMedium),
              Text(page['subtitle'], style: Theme.of(c).textTheme.bodyMedium),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(
                  'Practice · Sample data',
                  style: TextStyle(color: Theme.of(c).colorScheme.primary, fontWeight: FontWeight.w700),
                ),
              ),
              for (final part in content)
                if (!navigation.contains(part) && part['label'] != 'Back') ...[
                  if (part['kind'] == 'action' &&
                      (textQuery.isEmpty ||
                          ([
                            part['label'],
                            ...part['text'],
                          ].join(' ').toLowerCase().contains(textQuery)) ||
                          !const [
                            'customers',
                            'transfers',
                            'send-customer',
                          ].contains(id)))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Card(
                        child: ListTile(
                          title: Text(part['label']),
                          subtitle: (part['text'] as List).length > 1
                              ? Text((part['text'] as List).skip(1).join(' · '))
                              : null,
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => visit(part['to']),
                        ),
                      ),
                    )
                  else if (part['kind'] == 'field' &&
                      part['label'].toString().toLowerCase().contains('search'))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: TextFormField(
                        key: ValueKey('$id-search'),
                        initialValue: searches[id],
                        decoration: InputDecoration(
                          labelText: part['label'],
                          prefixIcon: const Icon(Icons.search),
                        ),
                        onChanged: (v) => setState(() => searches[id] = v),
                      ),
                    )
                  else if (part['kind'] == 'field' || part['kind'] == 'row')
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(child: Text(part['label'])),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              part['value'],
                              textAlign: TextAlign.end,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                    )
                  else if (part['kind'] == 'note')
                    Container(
                      margin: const EdgeInsets.symmetric(vertical: 8),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: Theme.of(c).colorScheme.surfaceContainerHighest,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            part['label'],
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          if (part['body'] != '') Text(part['body']),
                        ],
                      ),
                    )
                  else if (part['kind'] == 'text' || part['kind'] == 'step')
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Text(
                        part['label'],
                        style: part['kind'] == 'step'
                            ? Theme.of(c).textTheme.labelMedium
                            : Theme.of(c).textTheme.bodyLarge,
                      ),
                    ),
                ],
              if (navigation.isNotEmpty)
                Wrap(
                  spacing: 4,
                  children: [
                    for (final p in navigation)
                      TextButton(
                        onPressed: () => visit(p['to']),
                        child: Text(p['label']),
                      ),
                  ],
                ),
            ],
          );
        },
      ),
    ),
  );
}
