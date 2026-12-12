import '../../../shared/npay_brand.dart';
import 'package:material_ui/material_ui.dart';
import '../../../shared/npay_loader.dart';
import '../../receipts/receipt_preview.dart';
import '../../practice/presentation/agent_guide.dart';
import '../../support/presentation/support_page.dart';
import '../../accounts/presentation/agent_access.dart';
import '../../transfers/presentation/customer_wallet_transfer.dart';
import 'transfer_filters.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/agent_theme.dart';
import '../../accounts/data/account_repository.dart';
import '../../accounts/bloc/session_bloc.dart';
import '../../wallet/bloc/top_up_cubit.dart';
import '../../wallet/presentation/top_up_page.dart';
import '../../transfers/bloc/transfer_cubit.dart';
import '../../transfers/presentation/country_page.dart';
import '../data/agent_workspace_repository.dart';
import '../bloc/workspace_cubit.dart';
import 'workspace_widgets.dart';
import 'customer_registration.dart';

class AgentShell extends StatefulWidget {
  const AgentShell(this.account, {super.key});
  final Account account;
  @override
  State<AgentShell> createState() => _AgentShellState();
}

class _AgentShellState extends State<AgentShell> with WidgetsBindingObserver {
  int tab = 0, generation = 0;
  Map<String, String> filters = {};
  late final accounts = context.read<AccountRepository>();
  late final repo = AgentWorkspaceRepository(accounts.api);
  late final workspace = WorkspaceCubit(repo);
  late final transfers = TransferCubit();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    workspace.refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    workspace.close();
    transfers.close();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) refresh();
  }

  Future<void> refresh() async {
    setState(() {
      generation++;
    });
    await workspace.refresh();
  }

  Future<void> open(Widget screen) async {
    await Navigator.push(
      context,
      MaterialPageRoute<void>(builder: (_) => screen),
    );
    if (mounted) await refresh();
  }

  Future<void> send() async {
    await workspace.refresh();
    final s = workspace.state;
    if (!mounted ||
        !s.current ||
        s.summary?['wallet']?['restricted'] != false) {
      return;
    }
    await open(
      BlocProvider.value(value: transfers, child: const CountryPage()),
    );
  }

  void topup() => open(
    BlocProvider(create: (_) => TopUpCubit(accounts), child: const TopUpPage()),
  );
  void register([String? revision]) =>
      open(CustomerRegistration(repo, revision: revision));
  String t(String a, String b) => tr(context, a, b);
  String label(int i) => [
    t('Home', 'الرئيسية'),
    t('Customers', 'العملاء'),
    t('Transfers', 'التحويلات'),
    t('Wallet', 'المحفظة'),
  ][i];
  @override
  Widget build(
    BuildContext context,
  ) => BlocConsumer<WorkspaceCubit, WorkspaceState>(
    bloc: workspace,
    listener: (c, s) {
      final lang = s.summary?['language'];
      if (s.current && lang is String) c.read<LanguageCubit>().select(lang);
    },
    builder: (c, s) {
      final wallet = s.summary?['wallet'] as Map?,
          current =
              s.current && wallet != null && wallet['restricted'] == false;
      return Scaffold(
        appBar: AppBar(
          title: const NpayBrand(),
          actions: [
            IconButton(
              tooltip: t('Profile and support', 'الملف الشخصي والدعم'),
              icon: const Icon(Icons.account_circle_outlined),
              onPressed: () => open(_Profile(widget.account, repo)),
            ),
          ],
        ),
        bottomNavigationBar: NavigationBar(
          selectedIndex: tab,
          onDestinationSelected: (i) => setState(() => tab = i),
          destinations: [
            for (final (i, icon) in [
              Icons.dashboard_outlined,
              Icons.people_outline,
              Icons.swap_horiz,
              Icons.account_balance_wallet_outlined,
            ].indexed)
              NavigationDestination(icon: Icon(icon), label: label(i)),
          ],
        ),
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 680),
              child: RefreshIndicator(
                color: green,
                backgroundColor: Colors.white,
                onRefresh: refresh,
                child: ListView(
                  key: PageStorageKey(tab),
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                  children: [
                    if (tab == 0)
                      _HomeGreeting(name: widget.account.name)
                    else ...[
                      Text(
                        label(tab),
                        style: Theme.of(c).textTheme.headlineMedium,
                      ),
                      if (tab == 1)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text(
                            t(
                              'Assigned customers only',
                              'العملاء المعيّنون فقط',
                            ),
                          ),
                        ),
                      if (tab == 2)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text(
                            t(
                              'Your assigned transfer history',
                              'سجل التحويلات المعيّنة لك',
                            ),
                          ),
                        ),
                      if (tab == 3)
                        Padding(
                          padding: const EdgeInsets.only(top: 3),
                          child: Text(
                            t(
                              'Your allocated spending capacity',
                              'سعة الإنفاق المخصصة لك',
                            ),
                          ),
                        ),
                    ],
                    if (s.error != null)
                      RecordPanel(
                        icon: Icons.cloud_off,
                        title: t(
                          'Workspace could not refresh',
                          'تعذر تحديث مساحة العمل',
                        ),
                        subtitle: s.error,
                        action: refresh,
                      ),
                    if (s.loading) const NpayLoader(),
                    if (tab == 0 || tab == 3) ...[
                      const SizedBox(height: 12),
                      _Balance(wallet, s.summary?['asOf'], s.error != null),
                      if (s.current && wallet == null)
                        Text(
                          t(
                            'Ask your administrator for a private activation reference to open your AED wallet.',
                            'اطلب من المسؤول مرجع التفعيل الخاص لفتح محفظتك بالدرهم.',
                          ),
                        ),
                      if (wallet?['restricted'] == true)
                        Text(
                          t(
                            'Your wallet is restricted. Contact your administrator.',
                            'محفظتك مقيدة. تواصل مع مسؤولك.',
                          ),
                        ),
                      const SizedBox(height: 12),
                      if (tab == 0) ...[
                        const SizedBox(height: 10),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            onPressed: current ? send : null,
                            icon: const Icon(Icons.swap_horiz),
                            label: Text(t('Send money', 'إرسال أموال')),
                          ),
                        ),
                        const SizedBox(height: 7),
                        SizedBox(
                          width: double.infinity,
                          child: OutlinedButton.icon(
                            onPressed: current ? register : null,
                            icon: const Icon(Icons.person_add_alt_1),
                            label: Text(
                              repo.registrationDrafts.containsKey('new')
                                  ? t(
                                      'Continue customer registration',
                                      'متابعة تسجيل العميل',
                                    )
                                  : t('New customer', 'عميل جديد'),
                            ),
                          ),
                        ),
                        const SizedBox(height: 4),
                        _WorkspaceAction(
                          icon: Icons.add_circle_outline,
                          title: t('Request top-up', 'طلب تعبئة'),
                          subtitle: t(
                            'Request additional wallet capacity.',
                            'اطلب سعة إضافية للمحفظة.',
                          ),
                          onTap: s.current && wallet?['restricted'] != true
                              ? topup
                              : null,
                        ),
                      ] else
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            onPressed:
                                s.current && wallet?['restricted'] != true
                                ? topup
                                : null,
                            icon: const Icon(Icons.add_circle_outline),
                            label: Text(t('Request top-up', 'طلب تعبئة')),
                          ),
                        ),
                    ],
                    if (tab == 0) ...[
                      if ((wallet?['pendingCustomers'] ?? 0) != 0 ||
                          (s.summary?['pendingTopups'] ?? 0) != 0) ...[
                        SectionHeading(t('Pending work', 'قيد المتابعة')),
                        if ((wallet?['pendingCustomers'] ?? 0) != 0)
                          _WorkspaceAction(
                            icon: Icons.schedule_outlined,
                            title: t(
                              'KYC review pending',
                              'مراجعة الهوية معلّقة',
                            ),
                            subtitle:
                                '${wallet?['pendingCustomers']} ${t('customer(s) awaiting review', 'عميل بانتظار المراجعة')}',
                            onTap: () => setState(() => tab = 1),
                          ),
                        if ((s.summary?['pendingTopups'] ?? 0) != 0)
                          _WorkspaceAction(
                            icon: Icons.account_balance_wallet_outlined,
                            title: t('Top-up requests', 'طلبات التعبئة'),
                            subtitle:
                                '${s.summary?['pendingTopups']} ${t('request(s)', 'طلبات')}',
                            onTap: () => setState(() => tab = 3),
                          ),
                      ],
                    ],
                    if (tab == 1) ...[
                      const SizedBox(height: 12),
                      FilledButton.icon(
                        onPressed: current ? register : null,
                        icon: const Icon(Icons.person_add_alt),
                        label: Text(
                          repo.registrationDrafts.containsKey('new')
                              ? t(
                                  'Resume customer draft',
                                  'متابعة مسودة العميل',
                                )
                              : t('New customer', 'عميل جديد'),
                        ),
                      ),
                      SectionHeading(t('Customer directory', 'دليل العملاء')),
                      RecordList(
                        repo,
                        'customers',
                        customerTile,
                        key: ValueKey('customers-$generation'),
                        empty: t(
                          'No customers registered yet.',
                          'لم يسجل أي عميل بعد.',
                        ),
                        search: true,
                      ),
                    ],
                    if (tab == 2) ...[
                      const SizedBox(height: 10),
                      RecordList(
                        repo,
                        'transfers',
                        transferTile,
                        filters: filters,
                        key: ValueKey(
                          'transfers-$generation-${filters.toString()}',
                        ),
                        empty: t(
                          'No recorded transfers yet.',
                          'Ù„Ø§ ØªÙˆØ¬Ø¯ ØªØ­ÙˆÙŠÙ„Ø§Øª Ù…Ø³Ø¬Ù„Ø©.',
                        ),
                        search: true,
                        searchHint: t('Search reference', 'ابحث عن المرجع'),
                        searchHeader: Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Card(
                                child: ListTile(
                                  leading: CircleAvatar(
                                    backgroundColor: leaf,
                                    foregroundColor: green,
                                    child: const Icon(Icons.filter_list),
                                  ),
                                  title: Text(t('Filters', 'عوامل التصفية')),
                                  subtitle: Text(
                                    filters.isEmpty
                                        ? t(
                                            'Date, status, customer and route',
                                            'التاريخ والحالة والعميل والمسار',
                                          )
                                        : t(
                                            '${filters.length} filters applied',
                                            'تم تطبيق ${filters.length} عوامل تصفية',
                                          ),
                                  ),
                                  trailing: const Icon(Icons.chevron_right),
                                  onTap: () async {
                                    final selected =
                                        await showDialog<Map<String, String>>(
                                          context: c,
                                          builder: (_) =>
                                              TransferFilters(filters),
                                        );
                                    if (mounted && selected != null) {
                                      setState(() => filters = selected);
                                    }
                                  },
                                ),
                              ),
                              const SizedBox(height: 8),
                              SizedBox(
                                width: double.infinity,
                                child: FilledButton(
                                  onPressed: current
                                      ? () => open(CustomerWalletTransfer(repo))
                                      : null,
                                  child: Text(t('New transfer', 'تحويل جديد')),
                                ),
                              ),
                              const SizedBox(height: 10),
                              SectionHeading(
                                t('Recent transfer', 'أحدث التحويلات'),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                    if (tab == 3) ...[
                      SectionHeading(t('Top-up requests', 'طلبات التعبئة')),
                      RecordList(
                        repo,
                        'topups',
                        topupTile,
                        key: ValueKey('topups-$generation'),
                        empty: t('No top-up requests.', 'لا توجد طلبات تعبئة.'),
                      ),
                      SectionHeading(
                        t('Recent ledger activity', 'أحدث حركات المحفظة'),
                      ),
                      RecordList(
                        repo,
                        'entries',
                        entryTile,
                        key: ValueKey('wallet-activity-$generation'),
                        empty: t(
                          'No recent wallet activity.',
                          'لا توجد حركات حديثة للمحفظة.',
                        ),
                        previewLimit: 5,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
  Widget customerTile(BuildContext c, RowData r) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Card(
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 3),
        leading: const CircleAvatar(
          backgroundColor: leaf,
          foregroundColor: green,
          child: Icon(Icons.people_outline),
        ),
        title: Text(
          r['displayName'] is String && (r['displayName'] as String).isNotEmpty
              ? r['displayName'] as String
              : 'UIN ending ${r['uinSuffix'] ?? '—'}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        subtitle: Text(titleCase(r['status'] ?? 'DRAFT')),
        trailing: const Icon(Icons.chevron_right),
        onTap: () async {
          if (r['status'] == 'CHANGES_REQUIRED' && r['caseId'] is String) {
            try {
              final revision = await repo.customerRevision(
                r['caseId'] as String,
              );
              if (!c.mounted) return;
              await open(
                CustomerRegistration(
                  repo,
                  revision: r['caseId'] as String,
                  revisionData: revision,
                ),
              );
            } catch (e) {
              if (c.mounted) {
                ScaffoldMessenger.of(
                  c,
                ).showSnackBar(SnackBar(content: Text(errorText(e))));
              }
            }
            return;
          }
          if (r['status'] == 'REJECTED') {
            try {
              final detail = await repo.customerDetail(r['caseId'] as String);
              if (!c.mounted) return;
              await showDialog<void>(
                context: c,
                builder: (dialogContext) => AlertDialog(
                  title: const Text('Customer onboarding status'),
                  content: Text(
                    '${titleCase((detail['status'] ?? r['status'] ?? 'PENDING').toString())}'
                    '${(detail['decisionReason'] ?? '').toString().trim().isEmpty ? '' : '\n\n${detail['decisionReason']}'}'
                    '${detail['status'] == 'REJECTED' ? '\n\nThis case is closed. Contact compliance before creating another application.' : '\n\nTransfers are available after compliance approves the customer.'}',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.pop(dialogContext),
                      child: const Text('Close'),
                    ),
                  ],
                ),
              );
            } catch (e) {
              if (c.mounted) {
                ScaffoldMessenger.of(
                  c,
                ).showSnackBar(SnackBar(content: Text(errorText(e))));
              }
            }
            return;
          }
          await open(CustomerWalletTransfer(repo, customer: r));
        },
      ),
    ),
  );
  Widget transferTile(BuildContext c, RowData r) {
    final status = (r['status'] ?? '').toString();
    final uncertain = status == 'OUTCOME_UNKNOWN';
    final country = switch (r['currency']) {
      'BDT' => 'Bangladesh',
      'PHP' => 'Philippines',
      'PKR' => 'Pakistan',
      'INR' => 'India',
      _ => 'International',
    };
    final method = switch (r['currency']) {
      'BDT' => 'bKash',
      'PHP' => 'GCash',
      'PKR' => 'Bank transfer',
      'INR' => 'Bank transfer / UPI',
      _ => 'Transfer',
    };
    final stateLabel = uncertain
        ? t(
            'Status uncertain · Checking outcome',
            'الحالة غير مؤكدة · جارٍ التحقق',
          )
        : titleCase(status);
    return RecordPanel(
      icon: uncertain ? Icons.warning_amber_rounded : Icons.swap_horiz,
      title: '$country · $method',
      subtitle: '${r['id']} · ${money(r['debitMinor'])}\n$stateLabel',
      subtitleColor: uncertain ? const Color(0xff8a5a00) : null,
      action: () async {
        Map timeline;
        try {
          timeline = await accounts.api.request(
            'mobile/workspace/transfers/${r['id']}/timeline',
          );
        } catch (e) {
          if (c.mounted) {
            ScaffoldMessenger.of(
              c,
            ).showSnackBar(SnackBar(content: Text(errorText(e))));
          }
          return;
        }
        if (!c.mounted) return;
        await details(
          c,
          t('Transfer details', 'تفاصيل التحويل'),
          {
            'Reference': r['id'],
            'Status': titleCase(r['status']),
            'Quoted debit': money(r['debitMinor']),
            'Service fee': money(r['feeMinor']),
            if (r['receiptId'] != null) ...{
              'Receipt': r['receiptId'],
              'Recorded amount': money(r['receiptMinor'], r['receiptCurrency']),
              'Journal': r['journalId'],
            },
            for (final event in timeline['events'] ?? [])
              '${event['version']} · ${titleCase(event['state'])}': stamp(
                event['at'],
              ),
          },
          action: r['receiptId'] == null
              ? OutlinedButton.icon(
                  icon: const Icon(Icons.support_agent),
                  label: Text(
                    t('Ask about this transfer', 'استفسر عن هذا التحويل'),
                  ),
                  onPressed: () {
                    Navigator.pop(c);
                    open(SupportPage(accounts.api, reference: r['id']));
                  },
                )
              : OutlinedButton.icon(
                  icon: const Icon(Icons.ios_share_outlined),
                  label: Text(
                    t('Preview and share receipt', 'معاينة ومشاركة الإيصال'),
                  ),
                  onPressed: () {
                    Navigator.pop(c);
                    open(ReceiptPreview(r));
                  },
                ),
        );
      },
    );
  }

  Widget topupTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.add_card_outlined,
    title: money(r['amountMinor']),
    subtitle: '${titleCase(r['status'])} · ${stamp(r['createdAt'])}',
    action: () => details(c, t('Top-up request', 'طلب تعبئة'), {
      'Request': r['id'],
      'Amount': money(r['amountMinor']),
      'Status': titleCase(r['status']),
      'Submitted': stamp(r['createdAt']),
      'Payment receipt': r['hasReceipt'] == true ? 'Attached' : 'Missing',
      if (r['reason'] != null) 'Decision': r['reason'],
    }),
  );
  Widget entryTile(BuildContext c, RowData r) => RecordPanel(
    icon: Icons.account_balance_wallet_outlined,
    title: switch (r['code']) {
      'AGENT_AVAILABLE' =>
        (r['amountMinor']?.toString().startsWith('-') ?? false)
            ? t('Capacity recovered', 'تم استرداد السعة')
            : t('Allocation posted', 'تم ترحيل التخصيص'),
      'AGENT_RESERVED' => t('Transfer reserved', 'تم حجز التحويل'),
      'CAPACITY_CONSUMED' => t('Transfer settled', 'تم تسوية التحويل'),
      _ => titleCase(r['code']),
    },
    subtitle: '${money(r['amountMinor'])} · ${stamp(r['createdAt'])}',
    action: () => details(c, t('Wallet activity', 'حركة المحفظة'), {
      'Journal': r['journalId'],
      'Account': titleCase(r['code']),
      'Date': stamp(r['createdAt']),
      'Amount': money(r['amountMinor']),
    }),
  );
}

typedef RowData = Map<String, dynamic>;

class _HomeGreeting extends StatelessWidget {
  const _HomeGreeting({required this.name});
  final String name;
  @override
  Widget build(BuildContext context) {
    final hour = DateTime.now().hour;
    final greeting = hour < 12
        ? 'Good Morning'
        : hour < 17
        ? 'Good Afternoon'
        : 'Good Evening';
    return Padding(
      padding: const EdgeInsets.only(top: 5, bottom: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            '$greeting, $name',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 3),
          Text(tr(context, 'Npay · Agent workspace', 'Npay · مساحة الوكيل')),
        ],
      ),
    );
  }
}

class _WorkspaceAction extends StatelessWidget {
  const _WorkspaceAction({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });
  final IconData icon;
  final String title, subtitle;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Card(
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
        leading: CircleAvatar(
          backgroundColor: leaf,
          foregroundColor: green,
          child: Icon(icon, size: 20),
        ),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text(subtitle),
        trailing: const Icon(Icons.chevron_right),
        onTap: onTap,
      ),
    ),
  );
}

class _Balance extends StatelessWidget {
  const _Balance(this.wallet, this.asOf, this.stale);
  final Map? wallet;
  final String? asOf;
  final bool stale;
  @override
  Widget build(BuildContext c) => Container(
    padding: const EdgeInsets.all(20),
    decoration: BoxDecoration(
      color: forest,
      borderRadius: BorderRadius.circular(20),
    ),
    child: DefaultTextStyle(
      style: const TextStyle(
        fontFamily: 'Manrope',
        color: Colors.white,
        fontSize: 14,
        height: 1.45,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 3,
                height: 20,
                decoration: BoxDecoration(
                  color: const Color(0xffd7ae48),
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  tr(c, 'AVAILABLE CAPACITY', 'السعة المتاحة'),
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    letterSpacing: .45,
                  ),
                ),
              ),
            ],
          ),
          Text(
            money(wallet?['availableMinor']),
            style: const TextStyle(
              fontSize: 32,
              fontWeight: FontWeight.w700,
              letterSpacing: -1,
            ),
          ),
          Text(
            '${tr(c, 'Reserved', 'محجوز')} ${money(wallet?['reservedMinor'])}',
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
          if (asOf != null)
            Text(
              '${stale ? tr(c, 'Last known', 'آخر رصيد معروف') : tr(c, 'As of', 'حتى')} · ${stamp(asOf)}',
              style: const TextStyle(color: Color(0xffd4e8d5), fontSize: 12),
            ),
        ],
      ),
    ),
  );
}

class _Profile extends StatefulWidget {
  const _Profile(this.account, this.repo);
  final Account account;
  final AgentWorkspaceRepository repo;
  @override
  State<_Profile> createState() => _ProfileState();
}

class _ProfileState extends State<_Profile> {
  String? error;
  bool busy = false;
  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(title: Text(tr(c, 'Profile & support', 'الملف والدعم'))),
    body: ListView(
      padding: const EdgeInsets.all(20),
      children: [
        SectionHeading(widget.account.name),
        Text(widget.account.email),
        const SizedBox(height: 12),
        RecordPanel(
          icon: Icons.badge_outlined,
          title: tr(c, 'Account details', 'تفاصيل الحساب'),
          action: () => details(c, tr(c, 'Account details', 'تفاصيل الحساب'), {
            'Name': widget.account.name,
            'Email': widget.account.email,
            'Role': titleCase(widget.account.role),
          }),
        ),
        RecordPanel(
          icon: Icons.security,
          title: tr(c, 'Account security', 'أمان الحساب'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) =>
                  AgentAccessPage(widget.repo.api, mode: 'security'),
            ),
          ),
        ),
        RecordPanel(
          icon: Icons.percent,
          title: tr(c, 'Commissions', 'العمولات'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) => Scaffold(
                appBar: AppBar(title: Text(tr(c, 'Commissions', 'العمولات'))),
                body: ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    RecordList(
                      widget.repo,
                      'commissions',
                      (ctx, r) => RecordPanel(
                        icon: Icons.percent,
                        title: money(r['amountMinor']),
                        subtitle: stamp(r['createdAt']),
                        action: () => details(ctx, 'Commission', {
                          'Reference': r['id'],
                          'Transfer': r['transferId'],
                          'Reversed': money(r['reversedMinor']),
                        }),
                      ),
                      empty: tr(
                        c,
                        'No commission accruals.',
                        'لا توجد عمولات مستحقة.',
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        RecordPanel(
          icon: Icons.language,
          title: tr(c, 'Language', 'اللغة'),
          subtitle: tr(
            c,
            'English · Change to Arabic',
            'العربية · التغيير إلى الإنجليزية',
          ),
          action: busy
              ? null
              : () async {
                  final locale = c.read<LanguageCubit>();
                  final value = await showDialog<String>(
                    context: c,
                    builder: (d) => SimpleDialog(
                      title: Text(tr(d, 'Language', 'اللغة')),
                      children: [
                        for (final l in ['en', 'ar'])
                          SimpleDialogOption(
                            onPressed: () => Navigator.pop(d, l),
                            child: Text(l == 'en' ? 'English' : 'العربية'),
                          ),
                      ],
                    ),
                  );
                  if (value == null || !mounted) return;
                  setState(() => busy = true);
                  try {
                    await widget.repo.language(value);
                    if (mounted) locale.select(value);
                  } catch (e) {
                    if (mounted) setState(() => error = errorText(e));
                  } finally {
                    if (mounted) setState(() => busy = false);
                  }
                },
        ),
        if (error != null) Text(error!),
        RecordPanel(
          icon: Icons.support_agent,
          title: tr(c, 'Help with a request', 'مساعدة بشأن طلب'),
          action: () => details(c, tr(c, 'Support', 'الدعم'), {
            tr(c, 'Top-up or identity review', 'مراجعة التعبئة أو الهوية'): tr(
              c,
              'Share the request or case reference with your Npay administrator. They can open it in Top-up requests or KYC review.',
              'شارك رقم الطلب أو الحالة مع مسؤول Npay ليتمكن من فتحها.',
            ),
            tr(c, 'Pending transfer', 'تحويل قيد المعالجة'): tr(
              c,
              'Open Transfers and refresh the original reference. A pending or unknown outcome must be reconciled before another submission.',
              'افتح التحويلات وحدّث المرجع الأصلي لمراجعة الحالة قبل أي إرسال جديد.',
            ),
          }),
        ),
        RecordPanel(
          icon: Icons.mail_outline,
          title: tr(c, 'Contact support', 'تواصل مع الدعم'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(
              builder: (_) => SupportPage(widget.repo.api),
            ),
          ),
        ),
        RecordPanel(
          icon: Icons.school_outlined,
          title: tr(c, 'Guided practice', 'تدريب إرشادي'),
          action: () => Navigator.push(
            c,
            MaterialPageRoute<void>(builder: (_) => const AgentGuide()),
          ),
        ),
        OutlinedButton.icon(
          onPressed: () async {
            final session = c.read<SessionBloc>();
            final yes = await showDialog<bool>(
              context: c,
              builder: (d) => AlertDialog(
                title: Text(
                  tr(d, 'Sign out of Npay?', 'تسجيل الخروج من Npay؟'),
                ),
                content: Text(
                  tr(
                    d,
                    'Your saved records will be available when you sign in again.',
                    'ستتوفر سجلاتك المحفوظة عند تسجيل الدخول مرة أخرى.',
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(d, false),
                    child: Text(tr(d, 'Cancel', 'إلغاء')),
                  ),
                  FilledButton(
                    onPressed: () => Navigator.pop(d, true),
                    child: Text(tr(d, 'Sign out', 'تسجيل الخروج')),
                  ),
                ],
              ),
            );
            if (yes == true && !session.isClosed) session.add(SignOut());
          },
          icon: const Icon(Icons.logout),
          label: Text(tr(c, 'Sign out', 'تسجيل الخروج')),
        ),
      ],
    ),
  );
}
