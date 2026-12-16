import 'package:flutter/services.dart' show Clipboard;
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../../../shared/npay_loader.dart';
import '../../../core/api.dart';
import '../bloc/session_bloc.dart';
import '../../agent_workspace/presentation/workspace_widgets.dart';

class AgentAccessPage extends StatefulWidget {
  const AgentAccessPage(
    this.api, {
    super.key,
    required this.mode,
    this.initialEmail = '',
  });
  final String initialEmail;
  final NpayApi api;
  final String mode;
  @override
  State<AgentAccessPage> createState() => _AgentAccessPageState();
}

class _AgentAccessPageState extends State<AgentAccessPage> {
  late final email = TextEditingController(text: widget.initialEmail);
  final ref = TextEditingController(),
      pass = TextEditingController(),
      confirm = TextEditingController(),
      code = TextEditingController();
  String? message, enrollmentUri, error;
  bool busy = false, recoverWithCode = false, done = false, needsCode = false;
  late final Future<dynamic>? security = widget.mode == 'security'
      ? widget.api.request('mobile/agent-access/security')
      : null;
  @override
  void dispose() {
    for (final c in [email, ref, pass, confirm, code]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> submit() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (widget.mode == 'security') {
        if (enrollmentUri == null) {
          final r = await widget.api.request('mobile/agent-access/enrollment', {
            'password': pass.text,
          });
          final returnedUri = r is Map ? r['otpauthUri'] : null;
          final legacySetupKey = r is Map ? r['setupKey'] : null;
          final nextUri = returnedUri is String
              ? Uri.tryParse(returnedUri)
              : legacySetupKey is String &&
                    RegExp(r'^[A-Z2-7]{32}$').hasMatch(legacySetupKey)
              ? Uri(
                  scheme: 'otpauth',
                  host: 'totp',
                  path: '/NpaySynthetic',
                  queryParameters: {
                    'secret': legacySetupKey,
                    'issuer': 'NpaySynthetic',
                    'digits': '6',
                    'period': '30',
                  },
                )
              : null;
          if (nextUri == null ||
              nextUri.scheme != 'otpauth' ||
              nextUri.host != 'totp' ||
              nextUri.queryParameters['secret'] == null) {
            throw StateError(
              'Authenticator setup could not be opened. Update the Npay app and try again.',
            );
          }
          if (mounted) {
            setState(() {
              enrollmentUri = nextUri.toString();
              pass.clear();
            });
          }
        } else {
          await widget.api.request('mobile/agent-access/confirm', {
            'code': code.text.trim(),
          });
          if (mounted) {
            setState(() {
              enrollmentUri = null;
              done = true;
              message =
                  'Authenticator enabled. Use a fresh code at your next sign-in.';
            });
          }
        }
      } else if (widget.mode == 'recovery' && !recoverWithCode) {
        if (!RegExp(
          r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
        ).hasMatch(email.text.trim())) {
          throw StateError('Enter your registered email.');
        }
        final result = await widget.api.request(
          'mobile/agent-access/request-recovery',
          {'email': email.text.trim()},
        );
        if (result['accepted'] != true) {
          throw StateError('Recovery request could not be confirmed.');
        }
        if (mounted) {
          setState(() {
            message = tr(
              context,
              'If the email belongs to an agent, your administrator can review the request on the Agents page. They will verify your identity and give you a single-use reference privately.',
              'إذا كان البريد مسجلاً، سيظهر الطلب في صفحة الوكلاء. سيتحقق المسؤول من هويتك ويسلمك مرجعاً خاصاً للاستخدام مرة واحدة.',
            );
            recoverWithCode = true;
          });
        }
      } else {
        if (!RegExp(
          r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
        ).hasMatch(email.text.trim())) {
          throw StateError('Enter your registered email.');
        }
        if (!RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(ref.text.trim())) {
          throw StateError(
            'Enter the complete private reference from your administrator.',
          );
        }
        if (pass.text != confirm.text ||
            pass.text.length < 12 ||
            pass.text.length > 128) {
          throw StateError('Enter matching passwords of 12 to 128 characters.');
        }
        final result = await widget.api.request('mobile/agent-access/redeem', {
          'purpose': widget.mode,
          'reference': ref.text.trim(),
          'email': email.text.trim(),
          'password': pass.text,
          if (code.text.isNotEmpty) 'code': code.text.trim(),
        });
        if (result['updated'] != true) {
          throw StateError('Password change could not be confirmed.');
        }
        if (mounted) {
          setState(() {
            done = true;
            pass.clear();
            confirm.clear();
            ref.clear();
            code.clear();
            message =
                widget.mode == 'activation' &&
                    result['walletStatus'] == 'ACTIVE'
                ? tr(
                    context,
                    'Account activated. Sign in to view your AED wallet.',
                    'تم تفعيل الحساب. سجّل الدخول لعرض محفظتك بالدرهم.',
                  )
                : tr(
                    context,
                    'Password saved. Sign in with your new credentials.',
                    'تم حفظ كلمة المرور. سجّل الدخول ببياناتك الجديدة.',
                  );
          });
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          error = errorText(e);
          if (error!.toLowerCase().contains('authenticator code')) {
            needsCode = true;
          }
        });
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget field(
    TextEditingController ctrl,
    String label, {
    bool hide = false,
    TextInputType? keyboard,
    int? max,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextField(
      controller: ctrl,
      enabled: !busy,
      obscureText: hide,
      autocorrect: false,
      enableSuggestions: false,
      keyboardType: keyboard,
      maxLength: max,
      decoration: InputDecoration(labelText: label),
    ),
  );
  @override
  Widget build(BuildContext c) {
    final securityMode = widget.mode == 'security',
        request = widget.mode == 'recovery' && !recoverWithCode;
    final title = securityMode
        ? tr(c, 'Account security', 'أمان الحساب')
        : widget.mode == 'activation'
        ? tr(c, 'Activate account', 'تفعيل الحساب')
        : tr(c, 'Recover access', 'استعادة الوصول');
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (busy) const NpayLoader(),
            if (message != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Text(message!, semanticsLabel: message),
              ),
            if (done)
              FilledButton(
                onPressed: () => securityMode
                    ? Navigator.pop(c)
                    : Navigator.pop(c, email.text.trim()),
                child: Text(
                  securityMode
                      ? tr(c, 'Done', 'تم')
                      : tr(c, 'Back to sign in', 'العودة إلى تسجيل الدخول'),
                ),
              )
            else if (securityMode)
              FutureBuilder(
                future: security,
                builder: (c, s) {
                  if (s.hasError) return Text(errorText(s.error!));
                  if (!s.hasData) return const NpayLoader();
                  final enrolled = s.data['enrolled'] == true;
                  final colors = Theme.of(c).colorScheme;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(
                                  color: colors.surfaceContainerHighest,
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: Icon(
                                  Icons.shield_outlined,
                                  color: colors.primary,
                                ),
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      tr(c, 'Authenticator', 'Authenticator'),
                                      style: Theme.of(c).textTheme.titleMedium
                                          ?.copyWith(
                                            fontWeight: FontWeight.w700,
                                          ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      enrolled
                                          ? 'Authenticator is enabled for sign-in.'
                                          : 'Add a verification code to protect your account.',
                                      style: Theme.of(c).textTheme.bodyMedium
                                          ?.copyWith(
                                            color: colors.onSurfaceVariant,
                                          ),
                                    ),
                                    const SizedBox(height: 10),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 10,
                                        vertical: 6,
                                      ),
                                      decoration: BoxDecoration(
                                        color: colors.surfaceContainerHighest,
                                        borderRadius: BorderRadius.circular(20),
                                      ),
                                      child: Text(
                                        'Active mobile sessions: ${s.data['sessions']}',
                                        style: Theme.of(c).textTheme.labelMedium
                                            ?.copyWith(color: colors.primary),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      if (!enrolled) ...[
                        const SizedBox(height: 12),
                        if (enrollmentUri == null)
                          Card(
                            child: Padding(
                              padding: const EdgeInsets.all(16),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Text(
                                    'Set up your authenticator',
                                    style: Theme.of(c).textTheme.titleMedium
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    'Confirm your password to create a private QR code for your authenticator app.',
                                    style: Theme.of(c).textTheme.bodyMedium
                                        ?.copyWith(
                                          color: colors.onSurfaceVariant,
                                        ),
                                  ),
                                  const SizedBox(height: 16),
                                  field(pass, 'Current password', hide: true),
                                  FilledButton(
                                    onPressed: busy ? null : submit,
                                    child: const Text('Continue setup'),
                                  ),
                                ],
                              ),
                            ),
                          )
                        else
                          Card(
                            child: Padding(
                              padding: const EdgeInsets.fromLTRB(
                                16,
                                16,
                                16,
                                14,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Text(
                                    'Scan to connect your authenticator',
                                    style: Theme.of(c).textTheme.titleMedium
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                  const SizedBox(height: 5),
                                  Text(
                                    'Scan this private QR code, then enter the six-digit code from your authenticator app.',
                                    style: Theme.of(c).textTheme.bodyMedium
                                        ?.copyWith(
                                          color: colors.onSurfaceVariant,
                                        ),
                                  ),
                                  const SizedBox(height: 14),
                                  Center(
                                    child: Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: Colors.white,
                                        borderRadius: BorderRadius.circular(18),
                                        border: Border.all(
                                          color: colors.outlineVariant,
                                        ),
                                      ),
                                      child: QrImageView(
                                        data: enrollmentUri!,
                                        version: QrVersions.auto,
                                        size: 196,
                                        backgroundColor: Colors.white,
                                        eyeStyle: const QrEyeStyle(
                                          eyeShape: QrEyeShape.square,
                                          color: Color(0xff174f3d),
                                        ),
                                        dataModuleStyle:
                                            const QrDataModuleStyle(
                                              dataModuleShape:
                                                  QrDataModuleShape.square,
                                              color: Color(0xff174f3d),
                                            ),
                                        semanticsLabel:
                                            'Npay authenticator enrollment QR code',
                                      ),
                                    ),
                                  ),
                                  const SizedBox(height: 14),
                                  field(
                                    code,
                                    'Six-digit authenticator code',
                                    keyboard: TextInputType.number,
                                    max: 6,
                                  ),
                                  FilledButton(
                                    onPressed: busy ? null : submit,
                                    child: const Text('Verify and enable'),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ],
                  );
                },
              )
            else ...[
              Text(
                widget.mode == 'activation'
                    ? tr(
                        c,
                        'Your Npay administrator gives you an activation reference privately. Enter it below within 30 minutes of issue.',
                        'يسلمك مسؤول Npay مرجع التفعيل بشكل خاص. أدخله خلال ٣٠ دقيقة من إصداره.',
                      )
                    : tr(
                        c,
                        'Your Npay administrator gives you the reference privately after verifying your identity. It expires 30 minutes after issue.',
                        'يسلمك المسؤول المرجع بشكل خاص بعد التحقق من هويتك. تنتهي صلاحيته بعد ٣٠ دقيقة من إصداره.',
                      ),
              ),
              const SizedBox(height: 16),
              field(
                email,
                'Registered email',
                keyboard: TextInputType.emailAddress,
              ),
              if (!request) ...[
                field(
                  ref,
                  tr(c, 'Private reference', 'المرجع الخاص'),
                  hide: true,
                ),
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton(
                    onPressed: busy
                        ? null
                        : () async {
                            try {
                              final data = await Clipboard.getData(
                                Clipboard.kTextPlain,
                              );
                              if (!mounted) return;
                              if (data?.text?.trim().isNotEmpty == true) {
                                ref.text = data!.text!.trim();
                                setState(() => error = null);
                              } else {
                                setState(
                                  () => error =
                                      'Copy the private reference first or enter it in the field.',
                                );
                              }
                            } catch (_) {
                              if (mounted) {
                                setState(
                                  () => error =
                                      'Paste or enter the reference in the field.',
                                );
                              }
                            }
                          },
                    child: Text(tr(c, 'Paste reference', 'لصق المرجع')),
                  ),
                ),
                field(pass, 'New password', hide: true),
                field(confirm, 'Confirm password', hide: true),
                if (needsCode)
                  field(
                    code,
                    'Authenticator code',
                    keyboard: TextInputType.number,
                    max: 6,
                  ),
              ],
              FilledButton(
                onPressed: busy ? null : submit,
                child: Text(request ? 'Request recovery' : 'Save password'),
              ),
              if (request)
                TextButton(
                  onPressed: busy
                      ? null
                      : () => setState(() => recoverWithCode = true),
                  child: const Text('I already have a recovery reference'),
                ),
            ],
            if (error != null)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  error!,
                  style: TextStyle(color: Theme.of(c).colorScheme.error),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
