import 'package:flutter/services.dart' show Clipboard;
import 'package:material_ui/material_ui.dart';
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
  String? message, secret, error;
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
        if (secret == null) {
          final r = await widget.api.request('mobile/agent-access/enrollment', {
            'password': pass.text,
          });
          if (mounted) {
            setState(() {
              secret = r['setupKey'];
              pass.clear();
            });
          }
        } else {
          await widget.api.request('mobile/agent-access/confirm', {
            'code': code.text.trim(),
          });
          if (mounted) {
            setState(() {
              secret = null;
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
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SectionHeading(tr(c, 'Authenticator', 'تطبيق المصادقة')),
                      Text(
                        s.data['enrolled'] == true
                            ? 'Authenticator enabled'
                            : 'Set up an authenticator to protect sign-in.',
                      ),
                      Text('Active mobile sessions · ${s.data['sessions']}'),
                      if (s.data['enrolled'] != true) ...[
                        const SizedBox(height: 18),
                        if (secret == null)
                          field(pass, 'Current password', hide: true)
                        else ...[
                          const Text(
                            'Add a time-based account named Npay in your authenticator. Enter this setup key on your own device, then confirm its six-digit code.',
                          ),
                          const SizedBox(height: 12),
                          SelectableText(secret!),
                          const SizedBox(height: 12),
                          field(
                            code,
                            'Authenticator code',
                            keyboard: TextInputType.number,
                            max: 6,
                          ),
                        ],
                        FilledButton(
                          onPressed: busy ? null : submit,
                          child: Text(
                            secret == null
                                ? 'Set up authenticator'
                                : 'Verify enrollment',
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
