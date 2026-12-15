"""Read-only AWS Free Plan preflight. Uses AWS CLI v2 credentials, never a project .env."""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
AMI = "/aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id"


def inspect(args):
    def aws(service, operation, *options, region=None):
        cmd = ["aws", service, operation, *options, "--profile", args.profile,
               "--region", region or args.region, "--output", "json", "--no-cli-pager"]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=120,
                                env={**os.environ, "AWS_EC2_METADATA_DISABLED": "true"})
        if result.returncode:
            raise ValueError(f"{service} {operation}: {result.stderr.strip()}")
        return json.loads(result.stdout)

    caller = aws("sts", "get-caller-identity")
    if caller["Account"] != args.account:
        raise ValueError("Profile points to a different account than the confirmed project ID.")
    plan = aws("freetier", "get-account-plan-state", region="us-east-1")
    if (plan["accountId"], plan["accountPlanType"], plan["accountPlanStatus"]) != (args.account, "FREE", "ACTIVE"):
        raise ValueError("Expected an active FREE plan on the confirmed account.")
    credit = plan["accountPlanRemainingCredits"]
    expires = datetime.fromisoformat(plan["accountPlanExpirationDate"].replace("Z", "+00:00"))
    if credit["unit"] != "USD" or expires <= datetime.now(timezone.utc):
        raise ValueError("The credit currency or plan expiration needs review.")
    remaining = Decimal(str(credit["amount"]))
    print(f"Active Free Plan. USD {remaining} left. Plan expires {expires:%Y-%m-%d %H:%M UTC}.")
    low = remaining <= 20
    if low:
        print("CREDIT ALERT: balance at or below USD 20." if remaining > 10 else "CREDIT ALERT: balance at or below USD 10.")
    if args.balance_only or remaining <= 0:
        return 2 if low else 0

    hw = aws("ec2", "describe-instance-types", "--instance-types", "t3.small",
             "--filters", "Name=free-tier-eligible,Values=true")["InstanceTypes"]
    if len(hw) != 1 or hw[0]["MemoryInfo"]["SizeInMiB"] != 2048:
        raise ValueError("Could not confirm the expected Free Tier EC2 class.")
    ami = aws("ssm", "get-parameter", "--name", AMI)["Parameter"]["Value"]
    images = aws("ec2", "describe-images", "--image-ids", ami, "--filters",
                 "Name=free-tier-eligible,Values=true", "Name=architecture,Values=x86_64",
                 "Name=state,Values=available")["Images"]
    if len(images) != 1:
        raise ValueError("The Canonical Ubuntu image does not pass the regional Free Tier filter.")
    print(f"Verified UbuntuAmi={ami} for {args.region}. Pin this ID in the reviewed stack.")
    offers = aws("ec2", "describe-instance-type-offerings", "--location-type", "availability-zone",
                 "--filters", "Name=instance-type,Values=t3.small")["InstanceTypeOfferings"]
    host_zones = {o["Location"] for o in offers}
    options = aws("rds", "describe-orderable-db-instance-options", "--engine", "postgres",
                  "--db-instance-class", "db.t4g.micro", "--vpc")["OrderableDBInstanceOptions"]
    versions = {}
    for opt in options:
        v = opt["EngineVersion"]
        if (v.startswith("17.") and opt["StorageType"] == "gp3" and opt["SupportsStorageEncryption"]
                and opt["MinStorageSize"] <= 20 <= opt["MaxStorageSize"]):
            versions.setdefault(v, set()).update(z["Name"] for z in opt["AvailabilityZones"])
    matches = 0
    for v, zones in sorted(versions.items()):
        if len(zones) >= 2 and host_zones & zones:
            print(f"PostgreSQL {v}: AppAz from {sorted(host_zones & zones)}, distinct SecondDbAz from {sorted(zones)}")
            matches += 1
    if not matches:
        raise ValueError("No matching PostgreSQL 17 configuration across two available zones.")
    aws("cloudformation", "validate-template", "--template-body", "file://" + str(HERE / "aws.yml"))
    aws("budgets", "describe-budgets", "--account-id", args.account, "--max-items", "1",
        "--query", "length(Budgets)", region="us-east-1")
    print(f"Passed regional catalog, image and template reads in {args.region}.")
    if args.execution_role:
        if not args.execution_role.startswith("arn:aws:iam::" + args.account + ":role/"):
            raise ValueError("Execution role must belong to the confirmed account.")
        actions = ["ec2:RunInstances", "ec2:CreateLaunchTemplate", "ec2:CreateVpc", "ec2:AllocateAddress",
                   "iam:CreateRole", "iam:PassRole", "rds:CreateDBInstance", "rds:CreateDBParameterGroup",
                   "s3:CreateBucket", "secretsmanager:CreateSecret", "logs:CreateLogGroup"]
        rows = aws("iam", "simulate-principal-policy", "--policy-source-arn", args.execution_role,
                   "--action-names", *actions)["EvaluationResults"]
        for row in rows:
            print(row["EvalActionName"], row["EvalDecision"])
        if not rows or any(row["EvalDecision"] != "allowed" for row in rows):
            raise ValueError("Review resource scopes, condition keys and denied actions in IAM.")
        print("Representative identity-policy simulation only. Review resource policies, boundaries, SCPs and dependent actions.")
    else:
        print("Deployment-role simulation pending. Supply --execution-role with the existing execution role ARN.")
    print("No resources created. Confirm the project region in AWS Settings and review the stack before approval.")
    return 2 if low else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--account", required=True, help="12-digit Npay project account from AWS Settings")
    parser.add_argument("--region", required=True, help="Npay project region from AWS Settings")
    parser.add_argument("--execution-role")
    parser.add_argument("--balance-only", action="store_true", help="Report actual credit balance, exit 2 at USD 20 or below")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9]{12}", args.account):
        parser.error("Expected a 12-digit Npay account ID")
    try:
        sys.exit(inspect(args))
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired) as exc:
        sys.exit(f"Preflight incomplete: {exc}")
