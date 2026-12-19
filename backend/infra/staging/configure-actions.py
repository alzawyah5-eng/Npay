"""One-time staging operator setup. Run with AWS_PROFILE set to the Npay profile."""
import json
import pathlib
import subprocess
import sys

region = "eu-north-1"
stack = "npay-staging-replacement"
role = "npay-staging-github-release"
document = "Npay-Staging-ActivateRelease"


def aws(*args):
    result = subprocess.check_output(
        ["aws", *args, "--region", region, "--output", "json", "--no-cli-pager"],
        text=True,
    )
    return json.loads(result) if result.strip() else None


def allow(actions, resources):
    return {"Effect": "Allow", "Action": actions, "Resource": resources}


if len(sys.argv) != 3 or not all(arg.isdecimal() for arg in sys.argv[1:]):
    sys.exit("Pass the GitHub owner ID and repository ID from the Npay repository metadata.")
owner_id, repo_id = sys.argv[1:]
account = aws("sts", "get-caller-identity")["Account"]
if account != "277601384303":
    sys.exit("Expected the Npay staging account")
deployment = aws("cloudformation", "describe-stacks", "--stack-name", stack)["Stacks"][0]
outputs = {o["OutputKey"]: o["OutputValue"] for o in deployment["Outputs"]}
bucket, host = outputs["Bucket"], outputs["InstanceId"]
if bucket != "npay-staging-artifacts-non0iptat8gr":
    sys.exit("Unexpected release bucket")
issuer = "token.actions.githubusercontent.com"
provider = f"arn:aws:iam::{account}:oidc-provider/{issuer}"
providers = aws("iam", "list-open-id-connect-providers")["OpenIDConnectProviderList"]
if provider not in [p["Arn"] for p in providers]:
    aws("iam", "create-open-id-connect-provider", "--url", "https://" + issuer,
        "--client-id-list", "sts.amazonaws.com")
subjects = [f"repo:{repo}:ref:refs/heads/main" for repo in (
    "alzawyah5-eng/Npay", f"alzawyah5-eng@{owner_id}/Npay@{repo_id}")]
trust = {"Version": "2012-10-17", "Statement": [{
    "Effect": "Allow", "Principal": {"Federated": provider},
    "Action": "sts:AssumeRoleWithWebIdentity", "Condition": {"StringEquals": {
        issuer + ":aud": "sts.amazonaws.com", issuer + ":sub": subjects}}}]}
script = pathlib.Path(__file__).with_name("activate-release.sh").read_text()
definition = {"schemaVersion": "2.2", "description": "Activate a verified Npay staging application release",
              "parameters": {key: {"type": "String", "allowedPattern": f"^[a-f0-9]{{{length}}}$"}
                             for key, length in (("Commit", 40), ("Digest", 64))},
              "mainSteps": [{"action": "aws:runShellScript", "name": "activate",
                             "inputs": {"timeoutSeconds": "900", "runCommand": [
                                 "bash -s -- " + bucket + " {{ Commit }} {{ Digest }} <<'NPAY_ACTIVATE'\n"
                                 + script + "\nNPAY_ACTIVATE"]}}]}
# Creation deliberately fails if either name is already owned by another configuration.
aws("ssm", "create-document", "--name", document, "--document-type", "Command",
    "--content", json.dumps(definition))
doc_arn = f"arn:aws:ssm:{region}:{account}:document/{document}"
read_doc = {"Version": "2012-10-17", "Statement": [
    allow(["ssm:GetDocument", "ssm:DescribeDocument"], doc_arn)]}
aws("iam", "put-role-policy", "--role-name", "npay-staging-host",
    "--policy-name", "ReadStagingReleaseDocument", "--policy-document", json.dumps(read_doc))
created = aws("iam", "create-role", "--role-name", role,
              "--assume-role-policy-document", json.dumps(trust))
policy = {"Version": "2012-10-17", "Statement": [
    allow("cloudformation:DescribeStacks", deployment["StackId"]),
    allow(["s3:PutObject", "s3:AbortMultipartUpload"], f"arn:aws:s3:::{bucket}/releases/*"),
    allow("ssm:SendCommand", [doc_arn,
                              f"arn:aws:ec2:{region}:{account}:instance/{host}"]),
    allow("ssm:ListCommandInvocations", "*"),
    allow("secretsmanager:GetSecretValue",
          f"arn:aws:secretsmanager:{region}:{account}:secret:/npay/staging/migration-*",
          {"StringEquals": {"aws:RequestedRegion": region}}),
    allow("ssm:StartSession",
          f"arn:aws:ec2:{region}:{account}:instance/{host}",
          {"StringEquals": {"aws:RequestedRegion": region}}),
    allow("ssm:StartSession",
          f"arn:aws:ssm:{region}::document/AWS-StartPortForwardingSessionToRemoteHost",
          {"StringEquals": {"aws:RequestedRegion": region}}),
    allow("ssm:TerminateSession",
          f"arn:aws:ssm:{region}:{account}:session/${{aws:userid}}-*",
          {"StringEquals": {"aws:RequestedRegion": region}}),
]}
aws("iam", "put-role-policy", "--role-name", role, "--policy-name", "PublishStagingRelease",
    "--policy-document", json.dumps(policy))
print(created["Role"]["Arn"])
