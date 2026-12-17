import '../../../shared/npay_icon.dart';

/// Only navigation lives here. Lesson content and transitions come from the
/// offline catalog, including the two separate transfer routes.
class PracticeTopic {
  const PracticeTopic(this.title, this.icon, this.start, this.sections);

  final String title;
  final NpayArt icon;
  final String start;
  final Map<String, List<String>> sections;
}

const practiceTopics = [
  PracticeTopic(
    'Customers & ID checks',
    NpayArt.customers,
    'customer-consent',
    {
      'Customer directory': ['customers', 'customer', 'customer-duplicate'],
      'Registration': [
        'customer-consent',
        'customer-phone',
        'id-details',
        'customer-address',
        'kyc-draft',
      ],
      'Capture & check an ID': [
        'camera-permission',
        'camera-denied',
        'capture-front',
        'capture-back',
        'retake',
        'ocr-review',
        'ocr-correction',
        'ocr-resolved',
      ],
      'KYC review & corrections': [
        'kyc-submit',
        'kyc-verification',
        'kyc-pending',
        'kyc-changes',
        'kyc-restricted',
        'kyc-rejected',
        'kyc-expired',
      ],
    },
  ),
  PracticeTopic('Send money', NpayArt.sendMoney, 'send-customer', {
    'Customers & beneficiaries': [
      'send-customer',
      'destination',
      'beneficiaries',
      'beneficiary-edit',
    ],
    'Bangladesh · bKash': [
      'bd-recipient',
      'bd-amount',
      'bd-review',
      'bd-payment',
      'bd-submit',
      'bd-submitting',
      'bd-processing',
      'bd-complete',
      'bd-receipt',
    ],
    'Philippines · GCash': [
      'ph-recipient',
      'ph-amount',
      'ph-review',
      'ph-payment',
      'ph-submit',
      'ph-submitting',
      'ph-processing',
      'ph-complete',
      'ph-receipt',
    ],
  }),
  PracticeTopic('Track a transfer', NpayArt.transactions, 'transfers', {
    'History & receipts': [
      'transfers',
      'transfer-filters',
      'transfer-ack',
      'receipt-share',
    ],
    'Transfer issues': [
      'transfer-unknown',
      'transfer-failed',
      'quote-expired',
      'insufficient',
      'payment-blocked',
    ],
  }),
  PracticeTopic('Wallet & top-ups', NpayArt.agentWallet, 'wallet', {
    'Balance & activity': ['wallet', 'ledger-detail', 'commissions'],
    'Top-up requests': [
      'topup',
      'topup-history',
      'topup-pending',
      'topup-approved',
      'topup-posted',
      'topup-rejected',
      'topup-cancelled',
      'topup-posting-issue',
    ],
  }),
  PracticeTopic('Account & sign-in', NpayArt.security, 'login', {
    'Sign in & activation': [
      'login',
      'invite',
      'contacts',
      'password',
      'mfa-enroll',
      'mfa',
    ],
    'Access issues': [
      'recovery',
      'suspended',
      'session-expired',
      'invite-invalid',
    ],
    'Workspace & settings': [
      'home',
      'profile',
      'account',
      'security',
      'language',
      'arabic-preview',
      'signout',
    ],
  }),
  PracticeTopic('Help & troubleshooting', NpayArt.customerSupport, 'support', {
    'Get help': ['support', 'access-denied', 'empty'],
    'Connection issues': ['offline', 'loading', 'network-error'],
  }),
];
