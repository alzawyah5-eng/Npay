"""Grant the existing main-branch release role least-privilege staging migration access."""
import json
import re
import subprocess

ACCOUNT = "277601384303"
REGION = "eu-north-1"
ROLE = "npay-staging-github-release"
STACK = "npay-staging-replacement"
REPO_SUBJECTS = {
    "repo:alzawyah5-eng/Npay:ref:refs/heads/main",
    "repo:alzawyah5-eng@352805084/Npay@1487052622:ref:refs/heads/main",
}
PROVIDER = f"arn:aws:iam::{ACCOUNT}:oidc-provider/token.actions.githubusercontent.com"


def aws(service, action, *args):
    result = subprocess.check_output(
        ["aws", "--profile", "npay-staging", "--region", REGION,
         "--no-cli-pager", "--output", "json", service, action, *args],
        text=True,
    )
    return json.loads(result) if result.strip() else {}


if aws("sts", "get-caller-identity")["Account"] != ACCOUNT:
    raise SystemExit("Unexpected AWS account.")
stack = aws("cloudformation", "describe-stacks", "--stack-name", STACK)["Stacks"][0]
outputs = {item["OutputKey"]: item["OutputValue"] for item in stack["Outputs"]}
instance = outputs.get("InstanceId", "")
bucket = outputs.get("Bucket", "")
if not re.fullmatch(r"i-[a-f0-9]+", instance) or bucket != "npay-staging-artifacts-non0iptat8gr":
    raise SystemExit("Unexpected Npay staging stack outputs.")

role = aws("iam", "get-role", "--role-name", ROLE)["Role"]
if role["Path"] != "/":
    raise SystemExit("Unexpected release role path.")
trust = role["AssumeRolePolicyDocument"]["Statement"]
trusted_subjects = set()
for statement in trust:
    principal = statement.get("Principal", {}).get("Federated")
    condition = statement.get("Condition", {}).get("StringEquals", {})
    subjects = condition.get("token.actions.githubusercontent.com:sub", [])
    if isinstance(subjects, str):
        subjects = [subjects]
    if principal == PROVIDER:
        trusted_subjects.update(subjects)
if not REPO_SUBJECTS.issubset(trusted_subjects):
    raise SystemExit("Release role trust does not match the Npay main branch.")

existing = aws("iam", "get-role-policy", "--role-name", ROLE,
               "--policy-name", "PublishStagingRelease")["PolicyDocument"]
statements = existing.get("Statement", [])
if not isinstance(statements, list):
    statements = [statements]
region_condition = {"StringEquals": {"aws:RequestedRegion": REGION}}
additions = [
    {"Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
     "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:/npay/staging/migration-*",
     "Condition": region_condition},
    {"Effect": "Allow", "Action": "ssm:StartSession",
     "Resource": f"arn:aws:ec2:{REGION}:{ACCOUNT}:instance/{instance}",
     "Condition": region_condition},
    {"Effect": "Allow", "Action": "ssm:StartSession",
     "Resource": f"arn:aws:ssm:{REGION}::document/AWS-StartPortForwardingSessionToRemoteHost",
     "Condition": region_condition},
    {"Effect": "Allow", "Action": "ssm:TerminateSession",
     "Resource": f"arn:aws:ssm:{REGION}:{ACCOUNT}:session/${{aws:userid}}-*",
     "Condition": region_condition},
]
for addition in additions:
    if addition not in statements:
        statements.append(addition)
policy = {"Version": existing.get("Version", "2012-10-17"), "Statement": statements}
encoded = json.dumps(policy, separators=(",", ":"))
if len(encoded) > 10240:
    raise SystemExit("The inline policy would exceed the IAM size limit.")
aws("iam", "put-role-policy", "--role-name", ROLE, "--policy-name", "PublishStagingRelease",
    "--policy-document", encoded)

verified = aws("iam", "get-role-policy", "--role-name", ROLE,
               "--policy-name", "PublishStagingRelease")["PolicyDocument"]["Statement"]
if not isinstance(verified, list):
    verified = [verified]
if any(addition not in verified for addition in additions):
    raise SystemExit("Staging migration permissions failed verification.")
print("Main-branch release role can read only the staging migration secret and tunnel through the staging host.")
