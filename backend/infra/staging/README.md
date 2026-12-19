# Npay AWS staging

The staging dashboard and mobile API support real agent and customer onboarding. Real Emirates ID evidence, customer records, and customer documents must be handled only within the approved staging environment and approved reviewer access. Customer SMS verification uses Twilio. Live payouts and agent cash collection remain disabled until separately authorized. Staging does not create synthetic agents, synthetic customers, mock opening balances, or synthetic transfer fixtures.

### Windows staging operator

From the Npay checkout, run `node backend/scripts/staging/operator.mjs invite` in PowerShell. Select a role and enter the verified tester's work email. The single-use enrollment link is copied to the clipboard. Run `node backend/scripts/staging/operator.mjs serve` and let that operator open the link on the authorized workstation and register their own passkey. During later reviews, open `http://localhost:4111` with the server running to obtain a short-lived proof. Use separate people for the Checker and Compliance roles. Close the server with Ctrl+C before inviting another operator. Port 15433 is reserved for this command's temporary SSM tunnel. The command uses the npay-staging AWS CLI profile and the staging RDS CA in the Windows OperatorTools directory.

`node backend/scripts/staging/operator.mjs check` remains available as a read-only staging preflight. Pushes to main apply pending, manifest-verified database schema migrations from the GitHub runner before activating the new app release. Investigate any checksum mismatch before proceeding. The pipeline changes schema only; it does not copy local table data.

On the dedicated host verify the new site's Nginx configuration and reload it after release activation. Build the Android tester app with `flutter build apk --debug --dart-define=NPAY_API_URL=https://npay.nukhbapay.com/v1`. Connect through the approved tester network.

## Local acceptance

### GitHub Actions

Pull requests to main run the Linux release build and the isolated PostgreSQL/browser acceptance test. Every push to main runs the same checks, uploads the tested dashboard, API and worker together, applies and verifies staging schema migrations through a short-lived SSM port-forward from the GitHub runner, then activates the release on the existing staging EC2 instance. A migration failure prevents activation. The workflow also supports a manual run on main.

For initial setup, sign in using the Npay staging operator profile and run `python backend/infra/staging/configure-actions.py 352805084 1487052622`. Set the GitHub repository Actions variable `NPAY_STAGING_DEPLOY_ROLE_ARN` to the returned ARN. For an already-configured role, `python backend/infra/staging/update-ci-migration-policy.py` adds and verifies the migration permissions. The role trusts GitHub OIDC for this repository's main branch. Its database access is limited to reading the staging migration secret, opening a port-forward session through the staging instance to the private RDS host, and terminating its own session. The EC2 host role does not receive migration credentials. Review changes to the activation script and publish them as a new default version of that SSM document before deploying a changed activation procedure.

The host must already have a working release under the current symlink and the systemd units described below. Activation verifies the archive digest, switches releases atomically, restarts all three services, and checks the dashboard and protected API endpoint. Failed startup restores the previous application release. Host provisioning and runtime credentials remain managed separately from migrations.

Use Node 24 and PostgreSQL 17. From a clean checkout install dependencies with `npm ci` separately in `backend` and `master-admin`. Build the backend with `npm run build`. Build the dashboard with `NPAY_SAME_ORIGIN_PROXY=true npm run build` (PowerShell uses `$env:NPAY_SAME_ORIGIN_PROXY='true'` first).

Run `node backend/tests/integration/aws-staging.mjs` as a non-root user. On Windows the backend optional dependency supplies PostgreSQL. On Linux set `PG17_BIN` if different from /usr/lib/postgresql/17/bin. Set `OPENSSL` if needed and install the dashboard Playwright Chromium browser. Set `NPAY_TEST_NGINX` to an absolute nginx executable to exercise the supplied site config, otherwise the browser test uses a local Node HTTPS proxy. The test generates its own temporary CA, database, credentials and organization, binds PostgreSQL to 127.0.0.2:5432 and uses ports 18410, 18430, 18443 and 18480. Its simulated RDS DNS lookup is process-local. It does not need the workstation database or .env.

## Release and AWS account

1. Confirm the existing project account and its assigned region in AWS Settings. Verify two available zones with the read-only preflight below. Set OperatorIPv4 to the approved tester or VPN public egress address with /32. Review the private ranges and the regional RDS PostgreSQL 17 minor version, db.t4g.micro availability, costs, backups and the separate admin email. Review the proposed credit alerts below. Review a change set for aws.yml when authorized. It has one public EC2 host, two isolated RDS subnets, no DNS resources and no SSH ingress. Use the stack outputs for the real endpoint, target instance, artifact bucket and RDS master secret.
2. From the reviewed commit on a clean Linux x86-64 builder with Node 24, run `bash backend/infra/staging/build-release.sh HEAD /absolute/path/npay-release.tar.gz`. The script builds both applications and packages an explicit list of runtime files. Publish a versioned release under releases/ in the stack bucket, retain its SHA-256 digest separately, and verify the digest before unpacking root-owned under /opt/npay/releases/<commit>. Point /opt/npay/current at that release. Keep the previous release available for rollback. A database rollback requires a reviewed migration or an isolated restore from snapshot.
3. On the dedicated Ubuntu host install Node 24 at /usr/local/bin/node (verify the upstream signature and checksum), Nginx, OpenSSL, curl, AWS CLI v2, and the signed AWS CloudWatch agent. Enable SSM Agent. Use HTTPS package mirrors to match the outbound security group. Provide a root-owned private key at /etc/npay/tls/privkey.pem (0600) and certificate chain at /etc/npay/tls/fullchain.pem. For a private acceptance test, use a staging CA and resolve npay.nukhbapay.com only on the test client. Use an existing valid certificate or arrange issuance and renewal before public traffic. LWS controls DNS. This procedure requires no public DNS change for the private test.
4. Perform database initialization from an authorized operator environment with a private route to RDS, or through an SSM remote-host tunnel bound to loopback on a dedicated operator workstation. For a tunnel, use local port 5432 and resolve the exact RDS hostname to loopback for that operator session only. Keep the RDS hostname in the URLs for TLS. Install the AWS regional RDS CA bundle at /etc/npay/rds-ca.pem on the operator host. The install-host script retrieves the same bundle on the EC2 instance.

## Create secrets and initialize the database

Run the following in a protected Linux operator session. The secrets directory must be a new private directory outside the repository. Paths below assume the repository root. Use the exact RDS endpoint and intended HTTPS origin. Set AWS_REGION and MASTER_SECRET_ARN from the approved stack before running these commands.

```bash
set -eu
umask 077
p=/run/user/$(id -u)/npay-stage-init
export NPAY_TWILIO_ACCOUNT_SID=...
export NPAY_TWILIO_AUTH_TOKEN=...
export NPAY_TWILIO_FROM=...
node backend/scripts/staging/generate.mjs "$p" "$RDS_HOST" https://npay.nukhbapay.com "$STAGING_ADMIN_EMAIL"
for group in api worker migration; do
  aws secretsmanager put-secret-value --secret-id "/npay/staging/$group" \
    --secret-string "file://$p/$group.json" --query VersionId --output text
done
export NPAY_RDS_BOOTSTRAP_PASSWORD="$(aws secretsmanager get-secret-value --secret-id "$MASTER_SECRET_ARN" --query SecretString --output text | jq -er .password)"
node backend/scripts/staging/database.mjs bootstrap "$p/bootstrap.json"
unset NPAY_RDS_BOOTSTRAP_PASSWORD
node backend/scripts/staging/database.mjs migrate "$p/migration.json"
node backend/scripts/staging/database.mjs migrate "$p/migration.json"
node backend/scripts/staging/database.mjs seed-admin "$p/initialize.json"
```

The second migration must report zero. Bootstrap deliberately accepts only a fresh dedicated instance. The two NOLOGIN owners own separate schemas, the migrator assumes those roles during explicit migrations, and runtime logins have no ownership or DDL. Role passwords are SCRAM verifiers. Seed is repeatable and does not reset an existing admin password. Hand off the initial admin password through the staging password vault and escrow the generated role passwords and encryption keys there. Remove the temporary bundles after handoff. Retain the same keys for future deploys. Updating a secret alone does not rotate a PostgreSQL password or re-encrypt data. Coordinate database, ciphertext and service changes when rotating.

## Start and verify

### Replacement and independent recovery

The replacement stack is `npay-staging-replacement` in eu-north-1. It references the retained release bucket `npay-staging-artifacts-non0iptat8gr` with a separately installed and verified HTTPS-only policy. The bucket stays outside the stack lifecycle. Before execution, check its owner, region, versioning, encryption, ownership controls, public-access blocks and policy again. If another policy has appeared, reconcile it before execution because PutBucketPolicy replaces the policy. Keep the existing account budget. RDS requests one day of automated backups, deletion protection and snapshot-on-delete/replace. If RDS rejects one day during creation, capture the Database CREATE_FAILED reason and stop.

The independent copy is a PostgreSQL custom-format dump encrypted on the operator workstation with AES-256-GCM and an RSA-OAEP recipient. Keep it on an access-controlled backup volume outside AWS and outside the repository or OneDrive. The EC2 application role needs no additional permission. Run daily and before migrations after staging initialization. Check the exit status, record the date, recipient fingerprint and SHA-256 in the operator vault, and alert the operator after a missed copy. Keep at least the last seven successful daily copies and the last tested copy. Never rotate away the only verified restore point. This is an operator job to activate after deployment.

1. On a secure recovery workstation, generate the recipient key once using OpenSSL 3. Store the passphrase and encrypted private key separately in recovery custody. Give the backup job only the verified public certificate. Escrow the staging application encryption keys and role credentials separately. PostgreSQL database dumps exclude cluster-wide roles, database CONNECT grants and external application keys.

   ```bash
   umask 077
   openssl req -x509 -newkey rsa:3072 -sha256 -days 730 -subj '/CN=Npay staging backup' \
     -keyout npay-recovery.key -out npay-recipient.pem
   openssl x509 -in npay-recipient.pem -noout -fingerprint -sha256
   ```

2. Use Python 3.11+, OpenSSL 3 and PostgreSQL clients compatible with version 17. Set PGHOST to the exact verified RDS hostname from this stack, PGSSLROOTCERT to the trusted regional CA file, and PGPASSFILE to a private temporary password file for npay_provisioner. For an SSM tunnel on local port 5432, set PGHOSTADDR=127.0.0.1, retaining the real hostname for certificate verification. Set PG_BIN if the client binaries are outside PATH. The helper enforces verify-full and checks the connected role, database and server version.

   ```bash
   PGDATABASE=npay_staging python3 backend/infra/staging/database-backup.py backup \
     --cert /etc/npay-backup/npay-recipient.pem \
     --archive "/mnt/npay-backups/npay-$(date -u +%Y%m%dT%H%M%SZ).cms"
   ```

3. Use independently recorded checksums and a private encrypted scratch directory or tmpfs for recovery. Prepare an isolated PostgreSQL 17 environment with the same staging role names and memberships from the role bootstrap. Using a dedicated recovery host with the identifier npay-staging-recovery is supported. Create an empty database from template0, e.g. `CREATE DATABASE npay_restore_drill TEMPLATE template0`, run `REVOKE ALL ON DATABASE npay_restore_drill FROM PUBLIC` before use, and keep application services disconnected. Set PGHOST, PGHOSTADDR, PGPASSFILE and PGSSLROOTCERT for the recovery target. Restore uses the provisioner and preserves object owners and grants. It refuses the application database and rolls back failed SQL imports.

   ```bash
   PGDATABASE=npay_restore_drill python3 backend/infra/staging/database-backup.py restore \
     --archive "$ARCHIVE" --sha256 "$VAULT_SHA256" \
     --key /mnt/recovery-key/npay-recovery.key --scratch /mnt/encrypted-scratch
   ```

4. Compare migration checksums, the admin and organization scope, object ownership, RLS and runtime-role permissions with the source. Reapply the database-level connect/create restrictions from the staging bootstrap on a replacement database before any cutover. Invalidate restored sessions and recheck admin login and logout with the mock-only configuration. The isolated regression drill is `node backend/tests/integration/aws-staging.mjs --db-only --backup-check`. It uses throwaway keys and a local TLS-enabled PostgreSQL 17 server. The first hosted dump and restore must also pass because RDS manages the provisioner privileges. A permission error fails the backup. Keep forced row security and application grants intact. If RDS prevents a complete logical dump, report the error and review an encrypted manual RDS snapshot and restore into a new private instance, including the Free Plan and cost impact, before using that alternative.

Run `sudo env AWS_REGION=<region> bash /opt/npay/current/backend/infra/staging/install-host.sh` on the dedicated host after initialization. The root-only oneshot fetches the API and worker secrets into /run, systemd starts three separate service users and Nginx routes /v1/ to port 4100 and the dashboard to port 4300. Both Node listeners bind only to loopback. The service network allowlists require Ubuntu cgroup BPF support. Next can reach loopback. The API and worker can also reach the VPC resolver and the two RDS subnets in this stack. The root secret loader and CloudWatch agent use the instance role. On secret updates restart npay-secrets then npay-api and npay-worker. Check `nginx -t`, `systemctl is-active npay-api npay-worker npay-web nginx amazon-cloudwatch-agent` and the three CloudWatch streams. Check every release for failing service restarts. Configure a monitored renewal hook that reloads Nginx when the certificate is replaced.

From the HTTPS test client confirm unauthenticated GET /v1/admin/me returns 401, sign in, open Agents, reload the page, and check that Sign out returns to the form and revokes the old cookie. Check the Secure, HttpOnly, SameSite=Strict session cookie scoped to /v1/admin and that cross-origin and origin-less login/logout POSTs return 403. Confirm a mobile registration POST and a money-moving POST also return 403. Verify the instance can reach only the dedicated database endpoint for PostgreSQL and that RDS is private. Check RDS snapshots, log delivery and a restore drill before any public cutover.

## IAM and storage

The instance role in deployment-iam.py can read only the two runtime secrets and releases/* in the dedicated bucket, and describe streams, create streams and put log events in /npay/staging/services. For a current SSM Agent, allow ssm:UpdateInstanceInformation and the four ssmmessages channel operations. These actions require * for the resource. The instance needs no Parameter Store read access. The bucket uses SSE-S3 encryption, enforced TLS, versioning and Block Public Access. It stores release artifacts. Real customer files are disabled.

Keep deployment and database operator permissions off the instance role. The release publisher needs s3:PutObject on the staging releases/* prefix (and s3:AbortMultipartUpload for multipart uploads). The initializer needs secretsmanager:PutSecretValue on the three named staging secrets and secretsmanager:GetSecretValue on the dedicated RDS master secret and staging migration secret. Later migrations require only the migration secret and private database access. An SSM operator needs ssm:StartSession scoped to the Npay instance and authorized session document, plus ssm:ResumeSession and ssm:TerminateSession for their own sessions. CloudWatch reviewers need logs:DescribeLogStreams, logs:GetLogEvents and logs:FilterLogEvents for the staging group. Use account-scoped CloudFormation deployment privileges and restrict iam:PassRole to the stack execution role and the specific EC2 role. No DNS or permissions in another application account are required. The default AWS-managed encryption keys need no custom KMS grants.

For the corrected stack, bootstrap the dedicated host role, instance profile, execution role and release operator using `python backend/infra/staging/deployment-iam.py --install`. The bootstrap checks the account and refuses unrelated role paths, profiles or policies. The deployment operator passes only npay-staging-cloudformation to CloudFormation. The execution role can pass only npay-staging-host to EC2 and cannot create or edit IAM roles. Use the NpayEnvironment=staging stack tag, exact reviewed template, and a change set name starting with npay-secure-. The retained bucket and its transport policy are managed separately. Verify the bucket policy before publishing an artifact.

## Free Plan preflight

In AWS Settings check the existing Npay project account ID and assigned region. A CLI profile's default region is only a local preference. Use the Npay short-lived login. The preflight contacts STS, the global Free Tier billing endpoint, regional EC2, SSM, RDS and CloudFormation, and reads the account budget list. It never creates a change set or fetches a secret. Run from the repo root with Python 3.11+ and AWS CLI v2.

```text
python backend/infra/staging/free-plan-check.py --profile PROFILE --account PROJECT_ACCOUNT_ID --region PROJECT_REGION
```

The check requires an ACTIVE FREE plan with a positive USD balance, an eligible Ubuntu x86-64 image and instance type, and an orderable encrypted 20 GiB gp3 PostgreSQL 17 option. Select one reported minor version and two distinct zones. AppAz must also offer t3.small. Catalog availability does not reserve capacity or prove entitlement to every stack setting. If the account rejects a required feature, hold deployment and keep the existing plan.

The preflight identity needs sts:GetCallerIdentity, freetier:GetAccountPlanState, ec2:DescribeInstanceTypes, ec2:DescribeInstanceTypeOfferings, ec2:DescribeImages, ssm:GetParameter for the public Ubuntu AMI, rds:DescribeOrderableDBInstanceOptions, cloudformation:ValidateTemplate and budgets:ViewBudget (or the applicable Budgets read permission). Add --execution-role ARN to run a representative IAM simulation with iam:SimulatePrincipalPolicy. Review denials with their resource and condition context. The simulation uses wildcard resources and is advisory for resource-scoped policies. For the approved release, the execution role also needs EC2 launch-template lifecycle and version-read permissions. Check permission boundaries, project restrictions, the instance role and iam:PassRole separately.

## Capacity and credit estimate

The application host is a t3.small (2 Intel vCPU, 2 GiB), standard CPU credits, with one 24 GiB encrypted gp3 root disk. Build the release off-host. The three Node services each use a 256 MiB old-generation heap limit. RSS also includes native allocations, code and buffers. Ubuntu, Nginx, SSM and the CloudWatch agent share the host. Use for a low-concurrency demo. Check Linux MemAvailable, process RSS, OOM events and EC2 CPUCreditBalance during the first approved load test.

With that heap setting, the local Windows smoke test completed 82 migrations, login, protected-page refresh and logout. Observed peak working sets were approximately 105 MiB for Nest and 84 MiB for Next. A separate worker readiness run peaked at 77 MiB. These figures exclude operating-system and AWS agents, Linux runtime differences, database RAM and concurrent user load.

The single-AZ db.t4g.micro has 2 vCPU and 1 GiB. PostgreSQL 17 is compatible with this class. The Node clients use standard PostgreSQL over TLS, independently of the database CPU architecture. Each running service pool allows at most eight connections. Keep migrations separate from traffic. Watch RDS FreeableMemory, SwapUsage, DatabaseConnections, CPUCreditBalance and surplus-credit charges with standard CloudWatch metrics. The template keeps one day of automated backups, private subnets, forced TLS, encrypted storage, four Secrets Manager secrets and 14 days of application logs. RDS uses standard monitoring. There is no NAT gateway, load balancer, paid monitoring tier or extra public IP.

The local CLI profile points to eu-north-1. For that region the AWS public on-demand price lists give the following 730-hour estimate. Recalculate if AWS Settings shows a different region.

| Item | Assumption | USD/month |
|---|---|---:|
| Linux EC2 | t3.small at $0.0216/hour | 15.77 |
| PostgreSQL | db.t4g.micro at $0.016/hour | 11.68 |
| EBS | 24 GiB gp3 at $0.0836/GiB-month | 2.01 |
| RDS storage | 20 GiB gp3 at $0.12/GiB-month | 2.40 |
| Public IPv4 | One at $0.005/hour | 3.65 |
| Secrets Manager | Four at $0.40/month | 1.60 |
| **Base** | Unrounded total before variable usage | **37.10** |

Allow **$38–43/month** for light usage. This is a planning range. S3 releases/versions, CloudWatch log ingestion, requests, excess backup/snapshot storage, transfer and RDS surplus CPU credits can add cost. No legacy 750-hour allowance has been deducted. At the 14 December 2026 verified balance of $97.95, this is about **69–78 days** of continuous use, subject to the actual expiry date and other account spending. Stopping EC2/RDS reduces compute usage, while disk, IPv4, secrets and retained backups continue to consume credits. A stopped RDS instance automatically restarts after seven days.

[Stockholm EC2 price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/eu-north-1/index.csv) · [Stockholm RDS price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/eu-north-1/index.csv) · [AWS public IPv4 pricing](https://aws.amazon.com/vpc/pricing/) · [Secrets Manager pricing](https://aws.amazon.com/secrets-manager/pricing/)

## Active credit usage alerts

- **Remaining balance and expiry.** AWS sends periodic Free Plan emails. Use the same preflight command with --balance-only to read the balance directly, including across month boundaries. It emits a low-credit warning at $20, a critical warning at $10, and exits 2 for either. This is an on-demand check. No notification job has been activated.
- **Monthly usage email.** budget-request.json is a prepared AWS Budgets request for one notification-only account-wide budget. It emails the chosen recipient when actual gross monthly costs exceed $20, $40, $60 and $70. Promotional credits and refunds are excluded from the calculation. This monthly budget resets each month and can include usage by other stacks in the account. The existing npay-free-plan-gross-monthly budget is active for admin@nukhbalzawiya.com. Do not submit a duplicate. The Stockholm regional CloudFormation schema does not support AWS::Budgets::Budget. The budget is therefore separate from the regional stack. Alerts may lag usage and do not stop services.
- The Free Plan expiry reported on 14 December 2026 was 4 May 2027. Check the balance again before execution.

[AWS Free Plan monitoring](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/tracking-free-tier-usage.html) · [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/) · [AWS project region](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)
